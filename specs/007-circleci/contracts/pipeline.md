# Contract: CI/CD pipeline

Shared with `cl-cms-app` (same contexts, variable names, triggers and login). Deviations from the orchestrator's
shared contract: none in names or triggers. Login uses explicit `gcloud` instead of the `circleci/gcp-cli` orb
(research R1); the variables are the same.

## Workflows and jobs

| Workflow | Job | Runs on | Context | Requires | Executor |
|---|---|---|---|---|---|
| `api` | `gates` | every branch and PR (no tags) | none | — | `cimg/node:22.23.3` + remote Docker `docker29` |
| `api` | `publish-image` | `main` only | `cl-cms-test` | `gates` | `cimg/gcp:2026.10.1` + remote Docker `docker29` |
| `api` | *(P3: `migrate-test`, Cloud Run Job, between `publish-image` and `deploy-test`)* | | | | |
| `api` | `deploy-test` | `main` only | `cl-cms-test` | `publish-image` | `cimg/gcp:2026.10.1` |
| `api` | `smoke-test-test` | `main` only | `cl-cms-test` | `deploy-test` | `cimg/gcp:2026.10.1` |
| `api` | `mark-tested` | `main` only | `cl-cms-test` | `smoke-test-test` | `cimg/gcp:2026.10.1` |
| `release-prod` | `hold-prod` (`type: approval`) | tags `/^v\d+\.\d+\.\d+$/` only | — | — | — |
| `release-prod` | `promote-image` | same tags | `cl-cms-prod` | `hold-prod` | `cimg/gcp:2026.10.1` |
| `release-prod` | `deploy-prod` | same tags | `cl-cms-prod` | `promote-image` | `cimg/gcp:2026.10.1` |
| `release-prod` | `smoke-test-prod` | same tags | `cl-cms-prod` | `deploy-prod` | `cimg/gcp:2026.10.1` |

Workspace hand-off: `publish-image` and `promote-image` write `image-ref` (`<registry>/api@sha256:<64 hex>`);
`deploy-*` read it and write `deploy-status` (`deployed` or `superseded`), `service-url` and `revision` (empty when
superseded); `smoke-test-*` read all three and skip when superseded; `mark-tested` reads `deploy-status` (skips when
superseded) and `image-ref`.

Serial groups: `deploy-test`, `smoke-test-test`, `mark-tested` share `<< pipeline.project.slug >>/deploy-test`;
`deploy-prod`, `smoke-test-prod` share `<< pipeline.project.slug >>/deploy-prod`.

## Context variables

All non-secret. `cl-cms-test` and `cl-cms-prod` hold the same names with their own values; prod adds
`SOURCE_AR_REPO`.

| Variable | Read by |
|---|---|
| `GOOGLE_PROJECT_ID` | `gcp-auth.sh` (gcloud project) |
| `GOOGLE_PROJECT_NUMBER` | `gcp-auth.sh` (provider resource name) |
| `GOOGLE_COMPUTE_REGION` | `deploy-cloud-run.sh`, `smoke-test.sh` |
| `OIDC_WIP_ID` | `gcp-auth.sh` |
| `OIDC_WIP_PROVIDER_ID` | `gcp-auth.sh` |
| `OIDC_SERVICE_ACCOUNT_EMAIL` | `gcp-auth.sh` (impersonated), `smoke-test.sh` (identity token) |
| `AR_REPO` | `publish-image.sh`, `deploy-cloud-run.sh` (image must be under `$AR_REPO/api`), `promote-image.sh` (destination) |
| `CLOUD_RUN_SERVICE` | `deploy-cloud-run.sh`, `smoke-test.sh` |
| `RUNTIME_SERVICE_ACCOUNT` | `deploy-cloud-run.sh` |
| `SOURCE_AR_REPO` (prod only) | `promote-image.sh` |
| `FIREBASE_SITE`, `APP_URL`, `API_URL` | not read by the API pipeline (web app pipeline; `CORS_ORIGINS` comes from the committed env file) |

Built-in CircleCI variables used: `CIRCLE_OIDC_TOKEN`, `CIRCLE_SHA1`, `CIRCLE_TAG`, `CIRCLE_REPOSITORY_URL`.

## Scripts

| Script | Inputs (besides context variables) | Exit non-zero when |
|---|---|---|
| `check-deploy-env.sh <file> <test\|prod> <private\|public>` | the env file | bad line, duplicate key, `PORT`/`K_*` key, a key the API does not read, `NODE_ENV` ≠ `production`, an unrecognised `AUTH_PROVIDER`/`ALLOW_MOCK_AUTH` value, mock sign-in with non-private access, mock sign-in in prod |
| `gcp-auth.sh` | `CIRCLE_OIDC_TOKEN` | token or variable missing, exchange fails |
| `publish-image.sh <workspace dir>` | Docker build context `.` | build/push fails, digest unreadable |
| `deploy-cloud-run.sh <test\|prod> <private\|public> <max instances> <workspace dir>` | `<ws>/image-ref`, `deploy/<env>.env.yaml` | safety check fails, image ref not `$AR_REPO/api@sha256:…`, existing service's IAM policy does not match access (before deploying), new revision not ready or running another image, deploy fails, IAM policy does not match access (before or after the traffic move) |
| `smoke-test.sh <private\|public> <workspace dir>` | `<ws>/service-url`, `<ws>/revision` | serving revision is not `<ws>/revision`; no access or identity token; `/health/ready` not 200 after retries; private service answers an unauthenticated call |
| `mark-tested.sh <workspace dir>` | `<ws>/image-ref` | image ref not by digest; tagging fails |
| `install-crane.sh <dir>` | — | download does not match the pinned SHA-256 |
| `promote-image.sh <workspace dir>` | `deploy/prod.env.yaml` (safety check first), `crane` on `PATH` | safety check fails, `tested-<sha>` tag missing, digest differs after copy (no release tag then) |
