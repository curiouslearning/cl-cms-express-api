# Deploying cl-cms-api (GitHub Actions → the test VM)

CI/CD is GitHub Actions (`.github/workflows/`, specs/018-env-pipeline). The model, the GitHub Environments and secrets,
and the setup steps live in cl-cms-infra-tofu `docs/ENV-PIPELINE.md`. **Only test builds or deploys anything**; dev
and prod are placeholders that fail closed.

## At a glance

| When | Workflow / jobs | Environment, secrets |
|---|---|---|
| Pull request into `main` or `develop` | `ci.yml`: `gates` (lint, typecheck, `test:coverage`, build, image build), `test-db` (Postgres 16), `ci-scripts`, `workflows` (actionlint, zizmor). The same four checks on both; they must be green before a merge into either branch (constitution, Git Issue #38), but GitHub does not enforce it: neither branch has branch protection today. Nothing is published or deployed from a pull request or from `develop` | none |
| Push to `main` | `ci.yml` (the same checks) → `publish-image` (`scripts/ci/publish-image-once.sh` → `publish-image.sh`: `api:<sha>`, built once per commit, digest recorded) → `request-test-deploy` (`scripts/ci/request-test-deploy.sh`: a pin pull request on cl-cms-infra-tofu; its merge deploys test with migrations and rollback, and tags the image `tested-<sha>`) | `publish-image`: Environment `test` (keyless WIF, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_PUBLISHER_SERVICE_ACCOUNT` (the registry-writer-only publisher), `AR_REPO`). `request-test-deploy`: Environment `test` (the same main-only one), repo variable `INFRA_REPO`, **Environment secret** `INFRA_REPO_TOKEN` of `test` (not a repo secret, so no other branch's workflow can read it) |
| By hand | `dev.yml`: placeholder, fails closed | none |

- The image is built once per commit on `main`, by Docker on the runner, and pinned by digest. It is never rebuilt
  for another environment.
- Migrations run on the VM inside the deploy (`stack.sh release`: migrate with the new image before the switch, roll
  back the schema with it on failure). See "Migrations from the image" and "Schema rollback" below.

## Runtime settings

### Single VM (test, spec 015): the current test target

The test CMS runs on one Compute Engine VM with Docker Compose (Caddy, the SPA, this API, Postgres 16, uploads
in GCS). The API's settings for it are `deploy/test-vm.env.example` (`KEY=value`, for `env_file:`; a test keeps it
loadable), and what the compose file can rely on (port 3000, user `node`, `/health/live` and `/health/ready`, SIGTERM,
the password file, the migrate command) is `specs/015-vm-ready/contracts/vm-stack.md`.

### Migrations from the image (spec 015)

The image carries the migrations (`/app/drizzle`) and a built db CLI: `node dist/db.js migrate`, for example
`docker compose run --rm api node dist/db.js migrate` on the VM stack (devops runs it as the `migrate` service). It
needs only the database settings of the service. Deployed databases get **migrations only**: `seed`, `reset` and
`seed:ftm` are refused on any database that is not on the machine (such as the `postgres` service), on a database marked
as a deployment (`db:migrate` and start-up mark it when `CMS_DEPLOYMENT` is set, so an SSH tunnel to the VM cannot reset
it either), and on Cloud SQL.

### Catch up the language library once (spec 019 T025)

After migrations 0015 to 0020 are applied to a database that already holds phonics rows, run the catch-up once. It gives
those rows their `library_assets` registry rows and keeps everything else (languages, apps, contents, files). Use the
image that applied the migrations, `--dry-run` first.

0. **Back up the database first** (a dump or a disk snapshot of the VM's Postgres), so there is a way back.
1. Read the deployment marker: `node dist/db.js status` prints it (the test VM's is `test`). The database is marked, so
   both commands need `--deployment <marker>`.
2. On the VM, as the stack's one-off `migrate` container, dry run first, then the real run:

```sh
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js register-library --dry-run --deployment test
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T migrate node dist/db.js register-library --deployment test
```

Use the marker `status` prints in place of `test` if it differs. Add `--language <code>` for one language only. The dry
run lists `en grapheme: 26 would be registered, 0 already` per language and type and writes nothing; the real run prints
`... registered, ... already`, re-checks in one snapshot that every asset has one live registry row and prints
`invariant OK: every live asset has exactly one live registry row`.

**Expected result on the test database**: `en` with 26 graphemes, 26 phonemes and 8 words registered, exit 0 and the
`invariant OK` line. A second run registers 0 rows. If the invariant check exits 1 after an API image older than this
feature wrote an asset meanwhile, it means "rerun" the command. Exit codes: 0 done, 1 failed (a failing language is
rolled back), 2 usage, 5 deployment mismatch, 6 unknown migration, 7 schema not at head. `db:reset` and `db:seed` stay
local-only. Details: `env.README.md` ("Upgrading an existing database").

### Schema rollback (spec 016)

Every migration has a down (`drizzle/down/<tag>.sql`), and the image carries them. `node dist/db.js status` prints the
schema's `head:`; `node dist/db.js rollback --to <tag> --deployment <name>` rolls the schema back in one transaction,
refusing (before any change, with its own exit code) a step that would destroy data without `--allow-data-loss`, an
irreversible step, a missing or wrong `--deployment` on a marked database, and a database migrated by a newer image.
Run it with the image that applied the migrations (the new one). When to roll back versus fix forward, the
expand/contract practice and the runbook: [`docs/migrations.md`](migrations.md); what `deploy-vm.sh` runs and the exit
codes: `specs/016-migration-rollback/contracts/rollback-cli.md`.

### Database on the VM (spec 015)

The `postgres` container (Postgres 16, data on the VM's persistent disk) is reached at `postgres:5432` inside the
compose network: `DATABASE_URL=postgres://cms@postgres:5432/cms` with the password from `DATABASE_PASSWORD_FILE` (a
compose secret written from Secret Manager). One API container with `PG_POOL_MAX=5`, plus one connection for a
migration, against the container's `max_connections` (devops sets 30; the Postgres default is 100). Library imports
take up to 2 x `MCP_UPSERT_CONCURRENCY` of the pool, and the API logs a warning at start-up when `PG_POOL_MAX` is below
2 x `MCP_UPSERT_CONCURRENCY` + 2 (`env.README.md`); 5 clears it at the default concurrency 1, which needs 4.

### Database on Cloud SQL (spec 013): parked option

Not used by the current test target; kept for a Cloud Run deployment. With `DATA_SOURCE: "postgres"` a Cloud Run
service reaches Cloud SQL through the Cloud SQL connector:
`CLOUD_SQL_CONNECTION_NAME`, `DB_IAM_USER` (service account email without `.gserviceaccount.com`) and `DB_NAME` in
the service's settings, IAM database authentication as the runtime service account. No `DATABASE_URL` secret is mounted (the
API refuses one next to `CLOUD_SQL_CONNECTION_NAME`).

**Connections (Cloud SQL).** A shared `db-f1-micro` instance, whose default `max_connections` is 25 (Cloud SQL sets
it from memory: "tiny (~0.5 GB)" → 25), of which Postgres reserves 3 for superusers and Cloud SQL's own agents use a
few. The API's share, with `PG_POOL_MAX=3`:

| | connections |
|---|---|
| per instance (`PG_POOL_MAX`) | 3 |
| × up to 2 instances (`--max-instances 2`) | 6 |
| × 2 revisions while a `--no-traffic` deploy overlaps the old one | 12 |
| + 1 for `db:migrate` (pool of 1) | 13 |

**CPU throttling (Cloud Run).** By default Cloud Run throttles the CPU outside requests, so the connector's background refresh
of its ephemeral certificate (hourly) can run late, and the first connection after an idle spell can fail. The API
retries a failed Cloud SQL connection once (logged as `database connection failed, retrying once`), which covers
this. A full pool (every connection busy past `PG_POOL_CONNECT_TIMEOUT_MS`) is not retried: it is logged as
`database pool exhausted` and the query fails with pg-pool's `timeout exceeded when trying to connect`. `--no-cpu-throttling` (instance-based billing) removes the cause but bills the instance for its whole life,
not only during requests; not worth it for test traffic.

That leaves about 9 for the other apps on the instance. Raise `PG_POOL_MAX` only together with the instance tier
or after checking `SELECT count(*) FROM pg_stat_activity` under load.

## Switching on the CDN purge (Cloudflare, Git Issue #49)

Off by default: with any of the three settings below missing, Publish and rollback call nothing. It assumes the CDN in
front of the content bucket is Cloudflare (Git Issue #48, not decided for certain and not applied).

| Setting | Value |
|---|---|
| `CONTENT_PUBLIC_BASE_URL` | the base the CDN serves, on a host in the zone, e.g. `https://content-test.curiouslearning.net/` |
| `CLOUDFLARE_ZONE_ID` | the zone's ID (domain Overview page) |
| `CLOUDFLARE_CACHE_PURGE_TOKEN` | an API token with only "Cache Purge" on that zone; from Secret Manager, never a committed file |

1. With `OBJECT_STORE_DRIVER=gcs` a base on another host than `storage.googleapis.com` is accepted as it is; the host
   must serve the content bucket (#48). Changing the base changes every public content link.
2. The infra repo does not pass the two `CLOUDFLARE_` settings to the VM yet; that is part of switching on.
3. Cloudflare does not cache JSON by default: the zone needs a cache rule for the content, or there is nothing to purge.
   The rule must respect the origin's `Cache-Control` (`max-age=60` on the v2 files), not set a longer edge TTL: with a
   longer one, a failed purge leaves app users on the old files for that long.
4. Publish once, then request `static/v2/index.json` through the CDN: `CF-Cache-Status` should be `MISS`, and the
   publish should carry no `CDN_PURGE_FAILED` warning. A warning's reason is the log line
   `the CDN cache could not be cleared` (HTTP status and Cloudflare error codes).

The purge is by URL, at most 100 per request, 10 seconds each, without retries; the first failed request ends it, and
the publish succeeds anyway. Copies Cloudflare holds for requests sent with an `Origin` header (a browser game reading
the files from another site) may not be matched by a purge by URL; they expire on their cache time.

**To purge again** (after a `CDN_PURGE_FAILED` warning, once its cause is fixed), publish again or roll back again: each
purges every file it writes. There is no purge-only route. The files of a dropped language are not rewritten, so they are
not purged; they expire on their cache time.

## Lines to alert on

The API logs JSON lines to stdout (`{ time, level, msg, … }`), read with the container's logs.

| Line | Means | What it holds |
|---|---|---|
| `level` is `error` and `msg` is `audit entry not recorded` | an action's entry (a change, Publish, rollback, promote or move back) could not be confirmed as stored in three tries. Look for its `id` in the log first: a try may have been stored without its answer arriving. When it is not there, the log has a gap and this line is the entry's only copy. The line does not say how the action ended (`outcome` does): failed and refused actions have entries too | `entry`: the whole entry (its `id`, who, when, what, `outcome`, which records); `err`: why the last try failed |

One line per such entry, never repeated, and the message is fixed (`NOT_RECORDED_MESSAGE`), so an alert can match it
exactly, for example in the test VM's logs:

```sh
docker logs --since 24h <api container> 2>&1 | grep '"level":"error","msg":"audit entry not recorded"'
```

Several at once mean the database is refusing writes. The alert itself is set up in cl-cms-infra-tofu; none exists yet
(Git Issue #171).

## Checking changes locally

```bash
npm run test:coverage          # includes the workflow, env-file and script scenarios
for f in scripts/ci/*.sh; do bash -n "$f"; done
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12 -color   # the workflows
```
