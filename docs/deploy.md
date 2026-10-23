# Deploying cl-cms-api (CircleCI → Google Cloud Run)

> **Moving to GitHub Actions (spec 014).** The section "GitHub Actions" below describes the new pipeline. The CircleCI
> pipeline stays until the first green GitHub deploy, then a later task retires it.

The pipeline is `.circleci/config.yml`. Its shell lives in `scripts/ci/`, and the runtime settings of each environment
in `deploy/<env>.env.yaml`. Design notes: `specs/007-circleci/` (spec, research, contract). The GCP and CircleCI setup
steps for the user are in the workspace plan `cms.md`, section 7. This page is the reference for what the pipeline
expects from that setup.

## GitHub Actions (spec 014)

Workflows: [.github/workflows](../.github/workflows). Design: [specs/014-github-actions](../specs/014-github-actions/spec.md);
GitHub settings: [contracts/github-settings.md](../specs/014-github-actions/contracts/github-settings.md); infra:
[contracts/infra-contract.md](../specs/014-github-actions/contracts/infra-contract.md). The scripts below keep their
names and behaviour; the workflows set `CIRCLE_SHA1`/`CIRCLE_TAG` explicitly until CircleCI is retired.

| Environment | Trigger | Gate | Image |
|---|---|---|---|
| (none) | every PR into `develop` or `main` | required checks `gates`, `test-db`, `ci-scripts`, `workflows` | built, not pushed |
| `development` | push to `develop` | CI green + repository variable `DEVELOPMENT_DEPLOY_ENABLED=true` (else skipped) | built and pushed per push |
| `test` | a release is created (release PR merged): `release.yml` starts **Deploy release** on the tag | `check` + the `test` reviewer; `v*` tags only | built **once** per release (`publish-image-once.sh`), by digest |
| `production` | **by hand**: Deploy release on the tag, environment `production`, version typed again | `check` (newest test deployment succeeded) + `production` reviewers, no self-review; `v*` tags; `tested-<sha>` | the tested digest copied by crane (`promote-image.sh`), never rebuilt |

A deploy job, in order: `check-deploy-env.sh deploy/<env>.env.yaml <env> public` (before any login; mock sign-in on a
public service is refused, so test deploys wait for runbook F2's env file), `npm ci`, keyless login as the deployer
(`google-github-actions/auth`), image (above), **migrations** when the env file names Cloud SQL (`migrate-db.sh`: `npm
run db:migrate` through the connector, logged in a second time as the runtime account, which owns the tables; never a
seed or reset), `cloud-run-traffic.sh before`, `deploy-cloud-run.sh <env> public <max>`, `smoke-test.sh public`
(`/health/ready` on the Cloud Run URL; `/health` isn't behind the Hosting rewrite), `mark-tested.sh` (test), and on
any failure after the deploy `cloud-run-traffic.sh rollback` (traffic back to the previous revision, only if this
run's revision still serves). Test also attaches `cl-cms-api-image.txt` (the image by digest) to the release.

Migrations run before the new revision gets traffic and are not undone by a rollback (Drizzle has no down migrations),
so each migration must work with the previous release's code too (expand first, remove later).

**Releasing**: merge `develop` into `main` (reviewed PR, merge commit); release-please keeps a release PR with the next
version; merging it creates `vX.Y.Z`, a GitHub Release with generated notes, a Deploy release run for test waiting for
its reviewer, and a `main` → `develop` PR (merge it). **Promoting**: Actions → Deploy release → "Use workflow from":
Tags → `vX.Y.Z`; environment `production`; version `vX.Y.Z`; another person approves. **Rolling back**: automatic on a
failed smoke test; by hand, Deploy release for the earlier tag (production deploys an older approved release, as
`deploy-cloud-run.sh` always did), or `gcloud run services update-traffic`.

**Environment variables** (Settings → Environments → each): `GCP_WORKLOAD_IDENTITY_PROVIDER`,
`GCP_DEPLOYER_SERVICE_ACCOUNT`, `GOOGLE_PROJECT_ID`, `GOOGLE_COMPUTE_REGION`, `AR_REPO`, `CLOUD_RUN_SERVICE`,
`RUNTIME_SERVICE_ACCOUNT`, `CLOUD_RUN_MAX_INSTANCES` (test `2`, production `3`), and `SOURCE_AR_REPO` (production).
None is secret.

**Checked offline**: `bash -n` and `shellcheck -x -P SCRIPTDIR scripts/ci/*.sh`, actionlint, zizmor, the Gherkin suite.
**Only a real run proves**: the new WIF provider and its condition, the second (runtime) login and the connector with
its credentials file, `docker build`/push on the runner, `gh workflow run` on a tag, the deployment-status check,
`cloud-run-traffic.sh` against real gcloud output, release-please's PR, tag and release.

## At a glance

| When | Workflow | Jobs | Context |
|---|---|---|---|
| Every branch and pull request | `api` | `gates` | none |
| Push to `main` | `api` | `gates` → `publish-image` → `deploy-test` → `smoke-test-test` → `mark-tested` | `cl-cms-test` |
| Tag `vX.Y.Z` (e.g. `v1.4.0`) | `release-prod` | `hold-prod` (approval) → `promote-image` → `deploy-prod` → `smoke-test-prod` | `cl-cms-prod` |

- Test images are built once, on `main`. Prod never rebuilds: it copies, by digest, only an image that test ran and
  smoke-tested (tagged `tested-<commit sha>` by `mark-tested`).
- Login to GCP is keyless. CircleCI's OIDC token is exchanged through Workload Identity Federation for the deployer
  account. There are no keys or secrets in CircleCI or in this repository.
- **Mock phase (now):** the API only has mock data and mock sign-in, so test is deployed **private**
  (`--no-allow-unauthenticated`). Every prod deploy is refused until Google sign-in lands (see "Safety rules").

## Jobs

| Job | Image | What it does |
|---|---|---|
| `gates` | `cimg/node:22.23.3` | `npm ci` (npm cache keyed on `package-lock.json`), lint, typecheck, `test:coverage` (JUnit results in CircleCI's Tests tab, coverage report as an artifact), build, then `docker build` of the Dockerfile on remote Docker `docker29`. Nothing is pushed. |
| `publish-image` | `cimg/gcp:2026.10.1` | Logs in, builds the image for `linux/amd64`, pushes `$AR_REPO/api:<commit sha>`, reads the pushed digest from Artifact Registry and passes `$AR_REPO/api@sha256:…` on through the workspace (`image-ref`). |
| *(P3)* `migrate-test` | | Placeholder only, marked in the config: a Cloud Run Job that runs database migrations with the new image before `deploy-test`. Arrives with the database. |
| `deploy-test` | `cimg/gcp:2026.10.1` | Checks `deploy/test.env.yaml` (safety rules) before logging in. If the service exists, its IAM policy must already match `private`, or nothing is deployed. Then `gcloud run deploy $CLOUD_RUN_SERVICE` **by digest** with `--no-traffic`; the new revision must be the latest ready one and run exactly that digest; the IAM policy is checked again; traffic moves to that revision (`update-traffic --to-revisions=<revision>=100`); the policy is checked once more. The first deploy (no service yet) creates the service private and serves it directly. Passes the `run.app` URL (`service-url`) and the revision name (`revision`) on. |
| `smoke-test-test` | `cimg/gcp:2026.10.1` | Checks that the revision serving all traffic is the one this pipeline deployed (before and after), then calls `/health/ready` with a Google identity token (up to 12 tries, 5 s apart, for a cold start); fails on anything but 200. Also fails if an unauthenticated call is **not** refused (401/403). |
| `mark-tested` | `cimg/gcp:2026.10.1` | Tags the image `$AR_REPO/api:tested-<commit sha>` (`gcloud artifacts docker tags add`). Only images with this tag can be released. Does nothing when the deploy was superseded. |
| `hold-prod` | | Approval. Anyone with write access can click approve, but the jobs after it use the restricted `cl-cms-prod` context, so they fail unless the approver is in its security group. |
| `promote-image` | `cimg/gcp:2026.10.1` | Checks `deploy/prod.env.yaml` first. Installs `crane` (`install-crane.sh`, pinned and checksum-verified). Reads the digest of `$SOURCE_AR_REPO/api:tested-<commit sha>` (missing tag → refused), copies that digest to `$AR_REPO/api:<commit sha>`, checks the copy has the same digest, and only then adds the release tag. |
| `deploy-prod` | `cimg/gcp:2026.10.1` | As `deploy-test`, with `deploy/prod.env.yaml`, `public` access and up to 3 instances. |
| `smoke-test-prod` | `cimg/gcp:2026.10.1` | Same revision check, then `/health/ready` without a token (the service is public). |

**Order across pipelines.** `deploy-test`, `smoke-test-test` and `mark-tested` share the serial group
`<< pipeline.project.slug >>/deploy-test` (prod: `deploy-prod` and `smoke-test-prod` in `…/deploy-prod`), so only one
of them runs at a time. That does **not** make deploys run in commit order: CircleCI takes the group lock per job, and
whichever pipeline reaches its deploy first goes first. What is guaranteed instead:

- **No accidental rollback in test.** Before deploying to the existing test service, the deploy reads the
  `commit-sha` label of the revision serving all traffic. If that commit is a later one (a descendant of this
  pipeline's commit, checked with `git merge-base --is-ancestor`, fetching the commit if needed), the deploy is skipped
  and the job succeeds with `deploy-status` = `superseded`. The smoke test and `mark-tested` then skip too, so the
  skipped commit's image is never marked tested. If the serving commit cannot be fetched or compared, the job fails
  rather than risk a rollback; a revision without the label (deployed before this check existed) does not block the
  deploy.
- **Prod always deploys an approved tag**, even an older commit than the one serving: that is the rollback path (see
  "Releasing to prod"). The job logs `Rolling back from <serving revision> (<sha>) to <sha>` when it goes to an older
  commit, and never skips.
- **No wrong attribution.** The smoke test checks that the revision serving all traffic is the one its own pipeline
  deployed, before and after the health call. If a later pipeline replaced it in between, the older pipeline's smoke
  test fails and its image is not marked tested.

Cloud Run options (both environments): port 3000, 1 CPU, 1 GiB, request timeout 300 s, min 0 instances, max 2 (test)
or 3 (prod), runtime account `$RUNTIME_SERVICE_ACCOUNT`. Probes: startup on `/health/ready` (every 5 s, 3 s timeout, up
to 24 failures = 2 minutes), liveness on `/health/live` (every 30 s, 3 s timeout, 3 failures). Labels
`managed-by=circleci` and `commit-sha=<sha>` show what is running.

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

## CircleCI contexts

All values are non-secret. Names follow cms.md §7.8.4; prod adds `SOURCE_AR_REPO`.

| Variable | Example (test) | Used by |
|---|---|---|
| `GOOGLE_PROJECT_ID` | `cl-cms-test` | login (gcloud project) |
| `GOOGLE_PROJECT_NUMBER` | `123456789012` | login (Workload Identity provider path) |
| `GOOGLE_COMPUTE_REGION` | `us-central1` | deploy, smoke test |
| `OIDC_WIP_ID` | `circleci` | login |
| `OIDC_WIP_PROVIDER_ID` | `circleci` | login |
| `OIDC_SERVICE_ACCOUNT_EMAIL` | `cl-cms-deployer@cl-cms-test.iam.gserviceaccount.com` | login (impersonated); smoke test (identity token) |
| `AR_REPO` | `us-central1-docker.pkg.dev/cl-cms-test/cl-cms` | publish (push target); deploy (the image must be `$AR_REPO/api@sha256:…`); promote (destination) |
| `CLOUD_RUN_SERVICE` | `cl-cms-api` | deploy, smoke test |
| `RUNTIME_SERVICE_ACCOUNT` | `cl-cms-api-runtime@cl-cms-test.iam.gserviceaccount.com` | deploy |
| `SOURCE_AR_REPO` (**prod only**) | `us-central1-docker.pkg.dev/cl-cms-test/cl-cms` | promote (source: the test registry) |
| `FIREBASE_SITE`, `APP_URL`, `API_URL` | | not read by this pipeline (the web app's). The API's allowed origin is `CORS_ORIGINS` in the committed env file |

CircleCI's built-in `CIRCLE_OIDC_TOKEN` (audience = the CircleCI organization ID), `CIRCLE_SHA1` and `CIRCLE_TAG` are
also used. CircleCI only issues `CIRCLE_OIDC_TOKEN` to jobs that use a context, and the GCP provider only accepts
tokens carrying the environment's context ID (cms.md §7.7), which is why every GCP job uses a context.

## GCP identities and the roles they need

`$P` is the project, `$DEPLOYER` and `$RUNTIME` the two service accounts (cms.md §7.6).

### Deployer in test (`cl-cms-deployer@cl-cms-test`)

| Role | Granted on | Why |
|---|---|---|
| `roles/iam.workloadIdentityUser` | the deployer account, to `principalSet://…/workloadIdentityPools/circleci/attribute.project_id/<CircleCI project id>` | CircleCI may impersonate it (cms.md §7.7) |
| `roles/run.developer` | project | deploy the service, list and read services and revisions, read the IAM policy, move traffic |
| `roles/run.invoker` | project (or just the service) | smoke test calls the private service |
| `roles/iam.serviceAccountUser` | the runtime account only | deploy a service that runs as `$RUNTIME` |
| `roles/artifactregistry.writer` | repository `cl-cms` | push images, read their digests, add the `tested-` tag |
| **`roles/iam.serviceAccountOpenIdTokenCreator`** | **the deployer account itself** | smoke test mints its identity token. **Not in cms.md §7.6 yet**; see below |

```bash
use_env test
gcloud iam service-accounts add-iam-policy-binding $DEPLOYER \
  --member=serviceAccount:$DEPLOYER --role=roles/iam.serviceAccountOpenIdTokenCreator
```

(`roles/firebasehosting.admin` and `roles/serviceusage.serviceUsageConsumer` in cms.md §7.6 are for the web app's
pipeline. The API pipeline does not need them.)

### Deployer in prod (`cl-cms-deployer@crparent-cms`, phase C)

The same rows as test, in `crparent-cms` (with the WIF provider's condition naming the **prod** context), except:

- `roles/iam.serviceAccountOpenIdTokenCreator` is not needed while prod is public (its smoke test sends no token).
- **Plus** `roles/artifactregistry.reader` on the **test** project's `cl-cms` repository, so `promote-image` can read
  the tested image (cms.md §7.12 step 3).
- **Making the service public:** `roles/run.developer` cannot set IAM policies, so `deploy-prod`'s `--allow-unauthenticated`
  only warns and the IAM check then fails the first deploy (the service is created, but private). A project owner
  then runs once, and re-runs `deploy-prod`:

  ```bash
  use_env prod
  gcloud run services add-iam-policy-binding cl-cms-api --region=$REGION --member=allUsers --role=roles/run.invoker
  ```

  The alternative is granting the deployer `roles/run.admin`, which also lets it change IAM on every Cloud Run
  service in the project. The one-time binding is the smaller grant. The same applies to test when it goes public in
  phase B. If an organization policy restricts `allUsers` bindings (domain-restricted sharing), the binding fails and
  the policy needs an exception for this service.

### Runtime account (`cl-cms-api-runtime`)

Nothing during the mock phase: the API calls no Google API. Cloud Run sends its stdout to Cloud Logging without a
role. Phase B adds `roles/cloudsql.client`, `roles/cloudsql.instanceUser`, `roles/storage.objectAdmin` on the editable
bucket and `roles/secretmanager.secretAccessor` on each secret (cms.md §7.6, §7.8.1, §7.10).

### Cloud Run service agent (`service-<project number>@serverless-robot-prod.iam.gserviceaccount.com`)

Nothing to do. Google creates it with `roles/run.serviceAgent` when the Cloud Run API is enabled, and it can pull
from Artifact Registry in its own project. Each environment only runs images from its own registry (prod copies the
image first), so no cross-project pull permission is needed.

## Releasing to prod (phase C)

Prerequisites: cms.md §7.12 is done (prod project setup, `cl-cms-prod` context with the variables above plus
`SOURCE_AR_REPO`, WIF for the prod context, prod deployer may read the test registry), and `deploy/prod.env.yaml` no
longer turns mock sign-in on (Google sign-in has landed). Until then the release stops at `promote-image`, by design.

The `tested-` tag guards against accidents (releasing a commit that never ran in test), not against a malicious
member who can run jobs with the test context and could add the tag themselves. The real prod gate is the restricted
`cl-cms-prod` context together with the person who approves `hold-prod`.

1. Pick a commit on `main` whose `mark-tested` job passed. Only those images carry `tested-<commit sha>`, and
   `promote-image` refuses any other commit.
2. Tag it and push the tag:
   ```bash
   git tag -a v1.0.0 <commit sha> -m "Release v1.0.0"
   git push origin v1.0.0
   ```
   Tags must match `vX.Y.Z` exactly; any other tag starts nothing.
3. In CircleCI, open the `release-prod` workflow for the tag and approve `hold-prod`. Anyone with write access can
   click approve, but if you are not in the `cl-cms-prod` security group the prod jobs fail as unauthorized.
4. `promote-image` copies the tested image by digest, `deploy-prod` deploys it without traffic, checks it and moves
   traffic, and `smoke-test-prod` checks `/health/ready`.

**Rolling back:** re-run the `release-prod` workflow of the previous tag (same image digest). `deploy-prod` deploys it
even though a later commit is serving, and its log says `Rolling back from … to …`. Or move traffic in Cloud Run: `gcloud run services update-traffic cl-cms-api --region=$REGION --to-revisions=<previous revision>=100`.

## Pinned tools

| Tool | Version | Where | To update |
|---|---|---|---|
| Node image | `cimg/node:22.23.3` | `gates` | Docker Hub `cimg/node` tags |
| GCP image | `cimg/gcp:2026.10.1` (fixes the `gcloud` version) | GCP jobs | Docker Hub `cimg/gcp` tags; `gcp-auth.sh` prints the gcloud version |
| Remote Docker | `docker29` | `gates`, `publish-image` | CircleCI "Building Docker images" docs |
| crane | `v0.22.1`, SHA-256 `0ab7a1d6…4cda0` | `install-crane.sh` (used by `promote-image`) | go-containerregistry release `checksums.txt`, `Linux_x86_64` line |
| jest-junit | `^17.0.0` (dev dependency) | `gates` | npm |

No orb is used. Login is plain `gcloud` (`scripts/ci/gcp-auth.sh`), so every step shows in the job log.

## Checking changes locally

```bash
npm run test:coverage          # includes the pipeline, env-file and script scenarios
for f in scripts/ci/*.sh; do bash -n "$f"; done
bash scripts/ci/check-deploy-env.sh deploy/test.env.yaml test private
circleci config validate .circleci/config.yml   # CircleCI CLI
```

The scenarios run the scripts with stub `gcloud`, `docker` and `curl` commands, so they need no network or GCP.

## Not yet proven against real GCP

These parts are written from the documentation and tested with stubs only. Check them on the first live runs:

1. **Identity token for the smoke test.** The script calls the IAM Credentials `generateIdToken` API with the
   deployer's own access token, which needs the self-binding above. If it fails with 403, that binding is missing.
2. **Digest lookup.** `gcloud artifacts docker images describe … --format='value(image_summary.digest)'`. If the field
   name differs in the pinned gcloud, `publish-image` fails with "could not read the digest".
3. **IAM warning behaviour.** The deploy expects gcloud to warn, not fail, when `roles/run.developer` cannot change the
   invoker binding of an existing service. If gcloud fails instead, `deploy-test` fails on its second run. The fix is
   to remove the `--no-allow-unauthenticated`/`--allow-unauthenticated` flag from `scripts/ci/deploy-cloud-run.sh`:
   the IAM check after the deploy still enforces the access, and a new Cloud Run service is private by default.
4. **`crane auth login --password-stdin`** and the copy between two projects' registries (prod only, phase C).
5. **First `main` build.** It creates the `cl-cms-api` service. The domain mapping (cms.md §7.8.3) comes after it.
6. **The no-traffic rollout.** `gcloud run services list --filter=metadata.name=…` to detect an existing service,
   `status.latestCreatedRevisionName`/`latestReadyRevisionName`, `gcloud run revisions describe … spec.containers[0].image`,
   and the traffic filter `--flatten='status.traffic[]' --filter='status.traffic.percent=100'` in the smoke test. If a
   field name differs in the pinned gcloud, the job stops before moving traffic (or the smoke test fails), showing
   the value it read.
7. **`gcloud artifacts docker tags add`** for the `tested-` tag (needs `roles/artifactregistry.writer`, already granted).
8. **The `commit-sha` label on revisions.** The no-rollback check assumes `gcloud run deploy --labels` also labels the
   revision, readable as `metadata.labels.commit-sha` from `gcloud run revisions describe`. If only the service gets
   the label, the check finds none, logs "has no commit-sha label … deploying" and deploys anyway: only the rollback
   guard is lost. Check it with `gcloud run revisions describe <revision> --region=$REGION
   --format='value(metadata.labels.commit-sha)'` after the first deploys.
