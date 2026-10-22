# Deploying cl-cms-api (GitHub Actions → the test VM)

CI/CD is GitHub Actions (`.github/workflows/`, specs/018-env-pipeline). The model, the GitHub Environments and secrets,
and the setup steps live in cl-cms-infra-tofu `docs/ENV-PIPELINE.md`. **Only test builds or deploys anything**; dev
and prod are placeholders that fail closed.

## At a glance

| When | Workflow / jobs | Environment, secrets |
|---|---|---|
| Pull request into `main` | `ci.yml`: `gates` (lint, typecheck, `test:coverage`, build, image build), `test-db` (Postgres 16), `ci-scripts`, `workflows` (actionlint, zizmor). The four required checks | none |
| Push to `main` | `ci.yml` (the same checks) → `publish-image` (`scripts/ci/publish-image-once.sh` → `publish-image.sh`: `api:<sha>`, built once per commit, digest recorded) → `request-test-deploy` (`scripts/ci/request-test-deploy.sh`: a pin pull request on cl-cms-infra-tofu; its merge deploys test with migrations and rollback, and tags the image `tested-<sha>`) | `publish-image`: Environment `test` (keyless WIF, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `AR_REPO`). `request-test-deploy`: repo variable `INFRA_REPO`, repo secret `INFRA_REPO_TOKEN` |
| By hand | `dev.yml`: placeholder, fails closed | none |

- The image is built once per commit on `main`, by Docker on the runner, and pinned by digest. It is never rebuilt
  for another environment.
- Migrations run on the VM inside the deploy (`stack.sh release`: migrate with the new image before the switch, roll
  back the schema with it on failure). See "Migrations from the image" and "Schema rollback" below.
- **Retired, still in the tree only because product tests read them** (removed by express-api-dev,
  specs/018-env-pipeline/tasks.md, follow-up): `.circleci/config.yml` (both workflows `when: false`), the Cloud Run
  scripts `gcp-auth.sh`, `deploy-cloud-run.sh`, `smoke-test.sh`, `mark-tested.sh`, `promote-image.sh`,
  `install-crane.sh`, `check-deploy-env.sh`, and `deploy/{test,prod}.env.yaml`. None of them runs.

## Runtime settings: `deploy/<env>.env.yaml`

- Passed whole to `gcloud run deploy --env-vars-file`: **every variable not in the file is removed from the service**,
  so the file is the service's complete configuration. Changes are reviewed in pull requests like code.
- Format: `KEY: "value"` lines (values quoted), comments and blank lines. Only variables the API reads
  (`src/config/env.ts`); `PORT` is never set (Cloud Run sets it from `--port`). A test enforces all of this, and
  `test.env.yaml` must load through the API's own `loadEnv`.
- Non-secret values only. Secrets will come from Secret Manager (`--set-secrets`) once the API reads any.
- New settings (database, buckets, Google sign-in, `CMS_DEPLOYMENT`, …) are added by the task that makes the API read
  them. The target values are in cms.md §7.13.

### Single VM (test, spec 015): the current test target

The test CMS runs on one Compute Engine VM with Docker Compose (Caddy, the SPA, this API, Postgres 16, uploads
in GCS). The API's settings for it are `deploy/test-vm.env.example` (`KEY=value`, for `env_file:`; a test keeps it
loadable), and what the compose file can rely on (port 3000, user `node`, `/health/live` and `/health/ready`, SIGTERM,
the password file, the migrate command) is `specs/015-vm-ready/contracts/vm-stack.md`. `scripts/ci/check-deploy-env.sh`
is for the Cloud Run env files and is not run by that stack.

### Migrations from the image (spec 015)

The image carries the migrations (`/app/drizzle`) and a built db CLI: `node dist/db.js migrate`, for example
`docker compose run --rm api node dist/db.js migrate` on the VM stack (devops runs it as the `migrate` service). It
needs only the database settings of the service. Deployed databases get **migrations only**: `seed`, `reset` and
`seed:ftm` are refused on any database that is not on the machine (such as the `postgres` service), on a database marked
as a deployment (`db:migrate` and start-up mark it when `CMS_DEPLOYMENT` is set, so an SSH tunnel to the VM cannot reset
it either), and on Cloud SQL.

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
migration, against the container's `max_connections` (devops sets 30; the Postgres default is 100).

### Database on Cloud SQL (spec 013): parked option

Not used by the current test target; kept for a Cloud Run deployment. With `DATA_SOURCE: "postgres"` a Cloud Run
service reaches Cloud SQL through the Cloud SQL connector:
`CLOUD_SQL_CONNECTION_NAME`, `DB_IAM_USER` (service account email without `.gserviceaccount.com`) and `DB_NAME` in
the env file, IAM database authentication as the runtime service account. No `DATABASE_URL` secret is mounted (the
API refuses one next to `CLOUD_SQL_CONNECTION_NAME`).

**Connections (Cloud SQL).** A shared `db-f1-micro` instance, whose default `max_connections` is 25 (Cloud SQL sets
it from memory: "tiny (~0.5 GB)" → 25), of which Postgres reserves 3 for superusers and Cloud SQL's own agents use a
few. The API's share, with `PG_POOL_MAX: "3"` in `deploy/test.env.yaml`:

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

### Safety rules (`scripts/ci/check-deploy-env.sh`)

Run before every deploy and before a prod promotion, before any GCP login. It fails closed: a value it does not
recognise is refused, never read as "off".

- `AUTH_PROVIDER`: missing or exactly `mock` → mock sign-in **on**; exactly `firebase` → off; anything else (`Mock`,
  ` mock`, `""`, …) → refused.
- `ALLOW_MOCK_AUTH`: missing, `false` or `0` → off; `true` or `1` → **on**; anything else (`TRUE`, `yes`, …) → refused.
- `CMS_DEPLOYMENT` in a **prod** deploy: exactly `production`, or no line; anything else (`test`, ` test`, `TEST`,
  `""`, …) → refused, because `test` makes the API add the test admins to the allowlist (MIGRATION.md M23). The API
  itself refuses a value with surrounding whitespace.
- Keys: only the variables the API reads (an allowlist in the script, kept equal to `src/config/env.ts` by a test);
  `PORT` and any `K_*` are refused.

1. Mock sign-in on → the service must be deployed `private`. Anything else fails.
2. Mock sign-in on → any `prod` deploy fails. Today `deploy/prod.env.yaml` has `AUTH_PROVIDER: "mock"`, so
   `promote-image` fails at its first step. **This is intended**: prod stays inert until it is switched to
   `AUTH_PROVIDER: "firebase"` with its `FIREBASE_*` settings (spec 012; env.README.md, "Auth modes").
3. `NODE_ENV` must be `production` (in development mode the API allows mock sign-in without `ALLOW_MOCK_AUTH`).

The deploy also reads the service's IAM policy: before deploying (existing service), before moving traffic and after.
A `private` service whose `roles/run.invoker` includes `allUsers` or `allAuthenticatedUsers` fails the job, and so does
a `public` service without `allUsers`. gcloud only *warns* when it cannot change the policy (the deployer has
`roles/run.developer`, which cannot), so these checks are what guarantee the result. Because the first one runs before
anything is deployed, and the new revision gets no traffic until the later ones pass, a revision never serves with
the wrong access. When the policy is wrong, a project owner fixes the binding (the error prints the command) and
re-runs the job.

Developers who want the private test API: `gcloud run services proxy cl-cms-api --region=us-central1 --port=3000`
(needs `roles/run.invoker`), then run the web app locally against `localhost:3000`.

## Checking changes locally

```bash
npm run test:coverage          # includes the env-file and script scenarios
for f in scripts/ci/*.sh; do bash -n "$f"; done
docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:1.7.12 -color   # the workflows
```
