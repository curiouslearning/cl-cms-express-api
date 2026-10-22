# Research: GitHub Actions CI/CD (014)

Prior art: this repo's `.circleci/config.yml` and `scripts/ci/*.sh` (spec 007), whose behaviour is pinned by
`src/shared/runtime/__tests__/deploy-scripts.service.feature`, `deploy-env.service.feature` and
`pipeline.service.feature`. Citations are `path:line` at `5893672`. The cross-repo decisions (tokens, concurrency,
skipping development, tested marker, pins) are the same as cl-cms-app spec 011 research R3–R6, R9, R10 and are
summarised here.

## R1. What is carried over, and what is not

| CircleCI behaviour | Where | GitHub Actions |
|---|---|---|
| `gates`: npm ci, lint, typecheck, `test:coverage` with JUnit, build, `docker build --platform linux/amd64 --provenance=false` | `.circleci/config.yml:41-79` | `ci.yml` job `gates` (JUnit + coverage uploaded as artifacts) |
| `test:db` not in CI (constitution 1.3.0 follow-up TODO) | constitution Sync Impact Report | **New**: `ci.yml` job `test-db` with a PostgreSQL 16 service container |
| Keyless login with `gcp-auth.sh` (CircleCI OIDC → WIF, `create-cred-config`) | `scripts/ci/gcp-auth.sh:10-34` | **Not reused**: `google-github-actions/auth` does the same exchange for GitHub's token and removes the credentials after the job; `setup-gcloud` then logs gcloud in from that file. `gcp-auth.sh` stays for CircleCI until it is retired |
| Build, push, read the digest from the registry | `scripts/ci/publish-image.sh` | reused, wrapped by `publish-image-once.sh` so a retried test deploy reuses the image (R2) |
| Safety rules before any deploy | `scripts/ci/check-deploy-env.sh` | reused (run by `deploy-cloud-run.sh:38` and `promote-image.sh:17`); `development` added with test's rules |
| Deploy by digest, `--no-traffic`, checks, traffic move, IAM checks, "superseded" in test, rollback-by-older-tag in prod | `scripts/ci/deploy-cloud-run.sh` | reused unchanged apart from accepting `development` |
| Smoke test, revision check before and after | `scripts/ci/smoke-test.sh` | reused with `public` (runbook F3) |
| `tested-<sha>` marker after the test smoke test | `scripts/ci/mark-tested.sh` | reused |
| Promotion by digest with crane, release tag | `scripts/ci/promote-image.sh`, `install-crane.sh` | reused; `CIRCLE_TAG` = the version |
| Approval + restricted context for prod | `.circleci/config.yml:209-237` | `production` environment reviewers + WIF condition on the `environment` claim |
| Serial groups | `.circleci/config.yml:176-207` | `concurrency` per environment, never cancelling in-progress (app R6) |

**Deliberately not carried over**

- `main` → test on every merge (`.circleci/config.yml:179-207`): test takes releases, development takes `develop`.
- The private test service and its private smoke test (`.circleci/config.yml:189-201`): test is public now (F3). The
  private path stays in `smoke-test.sh` (development can still be deployed private if its env file needs mock sign-in,
  by changing one argument in `develop.yml`).
- `CIRCLE_*` variable names inside the scripts are **kept** (FR-009): the Gherkin scenarios pin them
  (`deploy-scripts.service.feature`, e.g. "missing environment variable(s): CIRCLE_SHA1"), and those tests are
  express-api-dev's to change. The workflows set `CIRCLE_SHA1`/`CIRCLE_TAG` explicitly from the release's commit and tag
  (never `GITHUB_SHA` implicitly: on a dispatched run it is the run's ref, which is right here, but an implicit fallback
  would silently take the wrong commit on any other trigger). `deploy-cloud-run.sh:155` labels revisions
  `managed-by=circleci`; the label value changes with the retirement.

## R2. Build once

The image is built by the first `test` deploy of a release (it needs the test registry's credentials, which only a
job in the `test` environment gets). `publish-image-once.sh` asks the registry for `$AR_REPO/api:$CIRCLE_SHA1`; when it
exists, it writes that digest to the workspace and builds nothing, otherwise it runs `publish-image.sh`. So a rejected
or failed test deploy that is started again deploys the same digest. Production never builds: `promote-image.sh`
copies `tested-<sha>` by digest (`promote-image.sh:36-44`).

Building in a credential-free job and pushing later was considered (an OCI tarball as a release asset). It would avoid
building after the reviewer's approval, but the image would cross a job boundary as a large file, and `publish-image.sh`
(tested) would no longer be the path. Not worth it for a reviewer-gated test deploy.

## R3. Migrations (runbook §3.2, D5)

`npm run db:migrate` through the Cloud SQL connector reads `CLOUD_SQL_CONNECTION_NAME`, `DB_IAM_USER`, `DB_NAME` (and
optional `CLOUD_SQL_IP_TYPE`) and requires `DATABASE_URL` to be unset (`src/config/env.ts:106-144`). Those values are in
the environment's committed `deploy/<env>.env.yaml` (F2). `migrate-db.sh <env-file>` reads them from that file (same
`KEY: "value"` format `check-deploy-env.sh` enforces) and runs `npm run db:migrate` with `DATABASE_URL` removed; with no
`CLOUD_SQL_CONNECTION_NAME` in the file it skips. The credentials are a second `google-github-actions/auth` login as
`$RUNTIME_SERVICE_ACCOUNT` (`export_environment_variables: false`), passed only to that step as
`GOOGLE_APPLICATION_CREDENTIALS`. Dev dependencies are installed before any login (`tsx` runs the migration), so no
install script ever runs with Google credentials in the environment. `db:seed`, `db:reset` and `db:seed:ftm` are never
run; the API refuses them on Cloud SQL anyway (`src/shared/db/local.ts:44-52`).

Assumption: the connector's auth library accepts the `external_account` credentials file with service-account
impersonation that `google-github-actions/auth` writes (runbook A7 is the same question for gcloud's file).

## R4. Rollback

`cloud-run-traffic.sh before <ws>` writes the revision serving 100% (`gcloud run services describe … --flatten
status.traffic[] --filter percent=100`, as `smoke-test.sh:44-50`) to `<ws>/previous-revision` (empty for a new
service). `rollback <ws>` acts only when `<ws>/deploy-status` is `deployed`: if the serving revision is still
`<ws>/revision`, it runs `gcloud run services update-traffic --to-revisions=<previous>=100` and checks the serving
revision again; if another revision serves, it refuses to touch it; with no previous revision it says so. It exits 0
when the previous revision serves at the end (or nothing of this run was deployed) and non-zero when it can't get
there; the job stays failed either way, because rollback only runs after a failed step.

## R5. Tested marker

Two layers: GitHub's deployment status for `test` (checked by `check-release.sh production`, app R9) and the registry
tag `tested-<sha>` (`promote-image.sh:36-38`), which only a successful test smoke test adds. The registry tag is the
authoritative one: a superseded test deploy succeeds as a job but adds no tag.

## R6. Changelog (D1)

No `CHANGELOG.md` exists and the constitution doesn't require one (`specs/004-production-hardening/spec.md:203`).
release-please runs with `skip-changelog: true`: version bump, tag and a GitHub Release whose notes are generated from
Conventional Commits. Nothing to reconcile.

## R7. Pins

As cl-cms-app research R10, plus PostgreSQL `postgres:16.14@sha256:95206741a5b214807675e14165369d05b93a9cf692223b616d07cca227e74b0b`
(16 as locally, Laragon PG16; the 16.14 tag dates from 2026-08-05) and crane v0.22.1 (unchanged,
`install-crane.sh:13-14`).
