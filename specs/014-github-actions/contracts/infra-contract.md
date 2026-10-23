# Infra contract: what the GitHub Actions workflows need from cl-cms-infra-tofu

Shared by cl-cms-app `specs/011-github-actions` and cl-cms-express-api `specs/014-github-actions` (the same text in
both). It is the input for an infra feature in `cl-cms-infra-tofu` (module `modules/cms-env`, one instance per
environment project), scheduled after the current `001-test-env` work. Nothing here is applied by these features.

Values in `<angle brackets>` come from tofu or GitHub. None of them is a secret, but project numbers stay out of the app
repos: they reach the workflows only through GitHub environment variables.

## 1. Identities

| Fact | Value |
|---|---|
| GitHub organization `curiouslearning` | `repository_owner_id` = `6443120` |
| `curiouslearning/cl-cms-react-app` (folder `cl-cms-app`) | `repository_id` = `1406129387` |
| `curiouslearning/cl-cms-express-api` | `repository_id` = `1406128663` |
| OIDC issuer | `https://token.actions.githubusercontent.com` |
| GitHub environments | `development`, `test`, `production` (one GCP project each; `development` does not exist yet) |

IDs rather than names in conditions and bindings: a deleted and re-created repository, or a renamed organization,
gets new IDs, so a look-alike can never match.

## 2. Workload Identity pool and provider (per environment project, next to the CircleCI one)

```hcl
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "github"            # var.github_wif_pool_id
  display_name              = "GitHub Actions"
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-actions" # var.github_wif_provider_id
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
    # allowed_audiences left empty: the default audience is the provider's own resource name, which is what
    # google-github-actions/auth requests by default.
  }
  attribute_mapping = {
    "google.subject"                 = "assertion.sub"   # repo:curiouslearning/<repo>:environment:<env>
    "attribute.repository_id"        = "assertion.repository_id"
    "attribute.repository_owner_id"  = "assertion.repository_owner_id"
    "attribute.environment"          = "assertion.environment"
    "attribute.ref"                  = "assertion.ref"
    "attribute.job_workflow_ref"     = "assertion.job_workflow_ref"
    # The binding key: one principalSet per (repository, environment).
    "attribute.repo_env"             = "assertion.repository_id + '/' + assertion.environment"
  }
  attribute_condition = local.github_condition[var.environment]
}
```

### Condition, per environment

Common part (every environment):

```cel
assertion.repository_owner_id == '6443120'
&& assertion.repository_id in ['1406129387', '1406128663']
&& assertion.environment == '<env>'
```

Plus, by environment:

| Environment | Extra clauses | Why |
|---|---|---|
| `development` | `&& assertion.ref == 'refs/heads/develop'` `&& assertion.job_workflow_ref.endsWith('/.github/workflows/develop.yml@refs/heads/develop')` | Only the develop workflow on `develop` |
| `test` | `&& assertion.ref_type == 'tag' && assertion.ref.startsWith('refs/tags/v')` `&& assertion.job_workflow_ref.matches('^curiouslearning/cl-cms-(react-app\|express-api)/\\.github/workflows/deploy\\.yml@refs/tags/v[0-9]+\\.[0-9]+\\.[0-9]+$')` | Only `Deploy release` started on a release tag |
| `production` | same as `test` | Same, and the `production` environment's reviewers have approved the job before GitHub issues the token |

A token without an `environment` claim (any job not bound to an environment, every PR job) never matches. GitHub only
issues a token with `environment: production` after that environment's protection rules pass, so the reviewers are part
of the credential, as the restricted CircleCI context was (cms.md §3).

Outputs to add: `github_wif_provider_name` (full `projects/<number>/locations/global/workloadIdentityPools/github/providers/github-actions`).

## 3. Service accounts and roles (least privilege, per environment project)

Recommended: split today's single `cl-cms-deployer` into one deployer per pipeline, so the SPA pipeline cannot touch
Cloud Run or the registry and the API pipeline cannot publish the site. Acceptable interim: keep the single deployer
and bind both repositories to it (union of the roles below).

### 3.1 `cl-cms-web-deployer` (new): the SPA pipeline

| Role | On | Used by |
|---|---|---|
| `roles/iam.workloadIdentityUser` | this SA, member `principalSet://iam.googleapis.com/<github pool name>/attribute.repo_env/1406129387/<env>` | `google-github-actions/auth` |
| `roles/firebasehosting.admin` | project | `scripts/ci/deploy.sh` (`firebase deploy --only hosting:app`); `scripts/ci/hosting-release.sh` (read the live release, create a rollback release) |
| `roles/run.viewer` (for `run.services.get`) | the Cloud Run service `cl-cms-api` in the same project (`google_cloud_run_v2_service_iam_member`; needs the service to exist) | firebase-tools checks the `run` rewrite's target exists when deploying (runbook §6.4, F5) |

**Rewrite prerequisite, every environment.** `firebase.json` is shared by all sites and rewrites `/api/**` to the
Cloud Run service `cl-cms-api` in `us-central1` (cms-app-dev T020), so **each** Firebase project (development, test and
production) needs that service, in that region, in the **same** project as the site, deployed and public (`api_public
= true`: Hosting sends no identity token, runbook A2) **before** the first SPA deploy there. Order per environment:
API deploy → `api_public` → SPA deploy.

### 3.2 `cl-cms-deployer` (existing): the API pipeline

| Role | On | Used by | Change |
|---|---|---|---|
| `roles/iam.workloadIdentityUser` | this SA, member `principalSet://…/<github pool>/attribute.repo_env/1406128663/<env>` | auth | **new** (CircleCI binding stays until CircleCI is retired) |
| `roles/run.developer` | project | `deploy-cloud-run.sh`, `cloud-run-traffic.sh` | unchanged |
| `roles/iam.serviceAccountUser` | the runtime SA only | `deploy-cloud-run.sh --service-account` | unchanged |
| `roles/artifactregistry.writer` | repository `cl-cms` | `publish-image.sh`, `publish-image-once.sh`, `mark-tested.sh` | unchanged (test, development); in production it is the promote target |
| `roles/artifactregistry.reader` | the **test** project's `cl-cms` repository | `promote-image.sh` (production only) | as cms.md §7.12 |
| `roles/run.invoker`, `roles/iam.serviceAccountOpenIdTokenCreator` (self) | | the private smoke test | **drop** in every environment once the API is public (runbook F3: test deploys `public`; `private_smoke_test = false`) |
| `roles/firebasehosting.admin` | project | SPA deploys | **drop** once `cl-cms-web-deployer` exists |

### 3.3 `cl-cms-api-runtime` (existing): database migrations

The API deploy job runs `npm run db:migrate` through the Cloud SQL connector **as the runtime account** (runbook §3.2),
before deploying, when the environment's `deploy/<env>.env.yaml` names a Cloud SQL instance.

| Role | On | Why |
|---|---|---|
| `roles/iam.workloadIdentityUser` | the runtime SA, member `principalSet://…/<github pool>/attribute.repo_env/1406128663/<env>` | the migration step impersonates it directly (no deployer → runtime chain) |
| `roles/cloudsql.client`, `roles/cloudsql.instanceUser` | the instance's host project (`modules/postgres-tenant`) | unchanged: the connector and IAM database login |

The runtime account owns the tables (runbook §2.2), so migrations need no other database role. Seeds and resets refuse
a Cloud SQL target in the API itself (`src/shared/db/local.ts`), and the workflow only ever runs `db:migrate`.

Note: this lets the API's deploy job act as the runtime account for the job's duration (its bucket and secret access
too). The alternative is a Cloud Run Job running migrations from the image, which needs the migration code in the image
(today it runs through `tsx` from the source tree). Decision D5 in the specs.

## 4. GitHub environment variables the workflows read

Set on each GitHub environment (`Settings → Environments → <env> → Environment variables`). Variables, not secrets:
none of these is secret, and variables show in logs, which keeps runs debuggable.

| Variable | cl-cms-app | cl-cms-express-api | Example (test) |
|---|---|---|---|
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | yes | yes | `projects/<number>/locations/global/workloadIdentityPools/github/providers/github-actions` |
| `GCP_DEPLOYER_SERVICE_ACCOUNT` | yes (`cl-cms-web-deployer@…`) | yes (`cl-cms-deployer@…`) | |
| `GOOGLE_PROJECT_ID` | yes | yes | `cl-cms-test` |
| `FIREBASE_SITE` | yes | | `cl-cms-test` |
| `APP_URL` | optional (custom domain; the smoke test falls back to `https://<site>.web.app`) | | |
| `GOOGLE_COMPUTE_REGION` | | yes | `us-central1` |
| `AR_REPO` | | yes | `us-central1-docker.pkg.dev/cl-cms-test/cl-cms` |
| `CLOUD_RUN_SERVICE` | | yes | `cl-cms-api` |
| `RUNTIME_SERVICE_ACCOUNT` | | yes | `cl-cms-api-runtime@cl-cms-test.iam.gserviceaccount.com` |
| `CLOUD_RUN_MAX_INSTANCES` | | yes | `2` (production `3`) |
| `SOURCE_AR_REPO` | | production only | the test registry |

## 5. What stays as it is

- The CircleCI pool, provider and bindings (`modules/cms-env/wif.tf`) stay until CircleCI is retired (a later task in
  both app repos, after the first green GitHub deploy); then the infra feature removes them.
- The Hosting site, the Cloud Run service's public binding (`api_public`), domain mappings and the registry.

## 6. How the infra feature can check it (offline)

`tofu validate` and the module's mock tests: pin the condition string per environment, the mapping keys, every new
member string and role in `iam_summary`, and that no binding uses a repository name instead of its ID.
