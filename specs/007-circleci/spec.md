# Feature Specification: CircleCI pipeline to Cloud Run

**Feature Branch**: `007-circleci`

**Created**: 2026-10-07

**Status**: Draft

**Input**: Orchestrator, task P1 (approved by the user 2026-10-07): "Add a CircleCI pipeline to cl-cms-express-api that
builds, tests and deploys the API to Google Cloud Run." Background: `ai-workspaces/cms.md` §3 (layout, environments,
pipelines, "Proving CI/CD on the mock build") and §7.13 (runtime settings). The orchestrator's prompt fixes a shared
pipeline contract (CircleCI 2.1, contexts `cl-cms-test` / `cl-cms-prod`, context variable names, keyless GCP login
through CircleCI OIDC and Workload Identity Federation, triggers, pinning) and API-specific requirements 1–9.

## Context

The API has no pipeline. It runs only on mock data and mock sign-in (`DATA_SOURCE=mock`, `AUTH_PROVIDER=mock`), and
the production image refuses to start unless `ALLOW_MOCK_AUTH=true`. The user is setting up a GCP test project
(`cl-cms-test`) and CircleCI contexts by following cms.md §7 phase A. This feature is the repository side: the
CircleCI config, the deploy scripts, the per-environment runtime settings and the operator documentation. Nothing is
deployed by the implementing agent: it cannot reach CircleCI or GCP.

## Clarifications

### Session 2026-10-07

Settled by the implementing agent from the orchestrator's task and cms.md; nothing here is a product decision.

- Q: `circleci/gcp-cli` orb or explicit `gcloud` for the OIDC login? → A: Explicit `gcloud iam
  workload-identity-pools create-cred-config` + `gcloud auth login --cred-file` in `scripts/ci/gcp-auth.sh`. The task
  allows either and prefers the most transparent. cms.md §3 mentions the orb; the context variable names stay exactly
  as cms.md §7.8.4 lists them, so the user's setup is unchanged. See research.md R1.
- Q: How does the deploy step know the service must be private? → A: Each deploy job states its access (`private` or
  `public`) as a job parameter. The safety check reads the committed env file: mock sign-in is "on" when
  `AUTH_PROVIDER` is `mock` or missing (the API's default) or `ALLOW_MOCK_AUTH` is `true`/`1`. Mock sign-in on and
  access not private → refuse. Mock sign-in on in prod → refuse, whatever the access. The check runs before any
  `gcloud` call. After the deploy, the script also reads the service's IAM policy and fails if a private service has
  an `allUsers` or `allAuthenticatedUsers` invoker binding.
- Q: What does `deploy/prod.env.yaml` hold today? → A: The prod values from cms.md §7.13 that the API reads, with
  `AUTH_PROVIDER: "mock"` (the only provider) and `ALLOW_MOCK_AUTH: "false"`. The safety check therefore refuses a
  prod deploy today, as the task requires. B-LATER-2 (Google sign-in) changes `AUTH_PROVIDER`.
- Q: Which settings go in the env files? → A: Only variables `src/config/env.ts` reads (`ENV_KEYS`), excluding `PORT`,
  which Cloud Run sets from `--port`. A test enforces this. Later settings (database, buckets, OAuth, `CMS_DEPLOYMENT`)
  arrive with the tasks that make the API read them.
- Q: How does the smoke test get a Google identity token under Workload Identity Federation? → A: It calls the IAM
  Credentials `generateIdToken` API for the deployer account with the deployer's own access token, audience = the
  service's `run.app` URL. This needs `roles/iam.serviceAccountOpenIdTokenCreator` for the deployer on itself
  (research.md R4). It is the one part most likely to need adjusting on the first live run.
- Q: How is the image copied from the test registry to the prod registry? → A: `crane copy` by digest (pinned
  release, checksum verified), then the destination digest is compared with the source (research.md R5).
- Q: JUnit test results? → A: Yes. `jest-junit` (dev dependency) writes JUnit XML in CI only; `store_test_results`
  uploads it.

## User Scenarios & Testing

### User Story 1 - Every push is checked (Priority: P1)

A developer pushes a branch or opens a pull request. CircleCI runs the same gates the constitution requires locally
(lint, typecheck, tests with the coverage threshold, build) and builds the container image.

**Independent Test**: the committed `.circleci/config.yml` defines a `gates` job, run for every branch with no
context and no filter, whose steps are `npm ci`, lint, typecheck, test with coverage, build and `docker build`.

**Acceptance Scenarios**:

1. **Given** any branch, **When** CircleCI runs, **Then** `gates` runs lint, typecheck, `test:coverage`, build and
   `docker build` of the repository Dockerfile, and fails the workflow if any of them fails.
2. **Given** an unchanged `package-lock.json`, **When** `gates` runs again, **Then** the npm cache keyed on the lock
   file is restored.
3. **Given** a test run in CI, **Then** JUnit results are stored for CircleCI's test view.

### User Story 2 - `main` deploys to test, privately, during the mock phase (Priority: P1)

A merge to `main` publishes an image to the test registry and deploys exactly that image, by digest, to the
`cl-cms-api` Cloud Run service in the test project, then smoke-tests it. During the mock phase the service runs with
mock sign-in and must not be reachable without a Google identity.

**Independent Test**: run the deploy script against a stub `gcloud` with the test env file: it calls
`gcloud run deploy` with the image digest, `--no-allow-unauthenticated`, the committed env file and the runtime
options; with a public access or a tag instead of a digest it refuses without calling `gcloud run deploy`.

**Acceptance Scenarios**:

1. **Given** a push to `main`, **When** `gates` passes, **Then** `publish-image` builds, tags `$AR_REPO/api:<commit>`,
   pushes, records the image digest and hands `$AR_REPO/api@sha256:…` to the next job through the workspace.
2. **Given** that image reference, **When** `deploy-test` runs, **Then** it deploys `$CLOUD_RUN_SERVICE` by digest in
   `$GOOGLE_COMPUTE_REGION` with `--service-account $RUNTIME_SERVICE_ACCOUNT`, port 3000, 0–2 instances, 1 CPU,
   1 GiB, a 300 s request timeout, all runtime settings from `deploy/test.env.yaml`, a startup probe on
   `/health/ready` and a liveness probe on `/health/live`, and `--no-allow-unauthenticated`.
3. **Given** `deploy/test.env.yaml` turns mock sign-in on, **When** a deploy asks for public access, **Then** the
   deploy fails before calling `gcloud run deploy`.
4. **Given** a private deploy, **When** the service's IAM policy grants `roles/run.invoker` to `allUsers` or
   `allAuthenticatedUsers`, **Then** the deploy job fails.
5. **Given** a deployed service, **When** `smoke-test-test` runs, **Then** it calls `/health/ready` on the service's
   `run.app` URL with a Google identity token, retries briefly for a cold start, and fails unless it gets 200; for a
   private service it also fails if an unauthenticated call is not refused (401/403).
6. **Given** a branch other than `main`, **Then** none of the publish, deploy or smoke-test jobs run.

### User Story 3 - Prod is gated and inert until phase C (Priority: P1)

A release to prod only starts from a version tag (`vX.Y.Z`), waits for a human approval, and runs with the
restricted `cl-cms-prod` context. It never rebuilds: it copies the image tested in test, by digest. While the API
only has mock sign-in, a prod deploy fails by design.

**Independent Test**: the committed config's prod jobs run only for tags matching `/^v\d+\.\d+\.\d+$/` and no
branch; `hold-prod` is an approval job; every later prod job requires it and uses `cl-cms-prod`. The deploy script
with `deploy/prod.env.yaml` refuses to deploy.

**Acceptance Scenarios**:

1. **Given** a push to any branch, including `main`, **Then** no prod job runs.
2. **Given** a tag `v1.2.3`, **When** CircleCI runs, **Then** `hold-prod` waits for approval; after approval
   `promote-image` copies `$SOURCE_AR_REPO/api:<commit>` by digest to `$AR_REPO/api:<commit>` (and tags it with the
   version) after verifying the digest is unchanged, then `deploy-prod` deploys that digest with
   `deploy/prod.env.yaml` and a smoke test checks it. Only a commit whose image passed `smoke-test-test` (tag
   `tested-<commit sha>`) can be promoted.
3. **Given** `deploy/prod.env.yaml` with mock sign-in on (today), **When** `promote-image` or `deploy-prod` runs,
   **Then** it fails before copying or deploying anything.
4. **Given** a tag such as `v1.2` or `release-1`, **Then** no prod job runs.

### User Story 4 - The operator knows what to set up (Priority: P2)

The user (or whoever runs GCP and CircleCI) reads one document that explains the pipeline, each job, every context
variable, the exact IAM roles of each identity, and how to promote to prod.

**Acceptance Scenarios**:

1. **Given** `docs/deploy.md`, **Then** it lists every context variable the config and scripts read, every job, the
   IAM roles of the test deployer, the prod deployer, the runtime account and the Cloud Run service agent, and the
   promotion steps.
2. **Given** the README, **Then** it points to `docs/deploy.md`.

### Edge Cases

- A context variable is missing → the script names it and exits non-zero before calling GCP.
- `$CIRCLE_OIDC_TOKEN` is missing (job without a context) → the login script fails with a message saying the job
  must use a context.
- The env file has an unquoted value, a duplicate key, a key the API does not read, `PORT`, or a line that is not
  `KEY: "value"` → the check fails, naming the line.
- `NODE_ENV` in the env file is not `production` → the check fails (development mode would allow mock sign-in
  without `ALLOW_MOCK_AUTH`).
- The image reference is a tag, or points outside `$AR_REPO/api` → the deploy refuses.
- The tag commit was never published to test (for example a tag on a branch commit) → `promote-image` fails because
  `$SOURCE_AR_REPO/api:<commit>` does not exist.
- The cold start takes longer than one request → the smoke test retries for about a minute.

## Requirements

### Functional Requirements

- **FR-001**: The repository MUST contain `.circleci/config.yml` (`version: 2.1`) with a `gates` job that runs on
  every branch and pull request, with no context: `npm ci`, `npm run lint`, `npm run typecheck`,
  `npm run test:coverage`, `npm run build`, then `docker build` of the repository Dockerfile on a pinned remote Docker
  version.
- **FR-002**: npm's download cache MUST be cached on the checksum of `package-lock.json`.
- **FR-003**: Docker images and the remote Docker version MUST be pinned to exact versions; any downloaded tool MUST be
  pinned and checksum-verified. No orb is used unpinned.
- **FR-004**: On `main` only, `publish-image` (context `cl-cms-test`) MUST build the image, push
  `$AR_REPO/api:$CIRCLE_SHA1`, read its digest from the registry and pass `$AR_REPO/api@<digest>` through the
  workspace.
- **FR-005**: `deploy-test` (context `cl-cms-test`, after `publish-image`) MUST deploy by digest with the options in
  User Story 2 scenario 2, using `deploy/test.env.yaml` via `--env-vars-file`.
- **FR-006**: `deploy/test.env.yaml` MUST set `NODE_ENV=production`, `TRUST_PROXY=1`, `SHUTDOWN_TIMEOUT_MS=8000`,
  `LOG_LEVEL=info`, `CORS_ORIGINS=https://cms-test.curiouslearning.net`, `DATA_SOURCE=mock`, `AUTH_PROVIDER=mock`,
  `ALLOW_MOCK_AUTH=true`, and point to cms.md §7.13 for later settings. Env files MUST only set variables the API
  reads, never `PORT`, and every value MUST be a quoted string.
- **FR-007**: Before any deploy (and before `promote-image`), a safety check MUST fail when mock sign-in is on and
  access is not private, and MUST fail for any prod deploy with mock sign-in on. It MUST fail closed: `AUTH_PROVIDER`
  other than missing, `mock` or `google`, and `ALLOW_MOCK_AUTH` other than missing, `true`, `1`, `false` or `0`, are
  refused (QA follow-up T006).
- **FR-008**: The deploy MUST fail if a private service's IAM policy lets `allUsers` or `allAuthenticatedUsers`
  invoke it, or a public service's policy does not let `allUsers` invoke it. For an existing service this is checked
  before deploying; the new revision is deployed without traffic, must be the latest ready revision running exactly
  the image digest, and only then receives traffic; the policy is checked again before and after the traffic move
  (QA follow-up T009).
- **FR-009**: `smoke-test-test` MUST call `/health/ready` on the service URL with a Google identity token, retry for
  a cold start, and fail on anything but 200; for a private service an unauthenticated call MUST be refused.
- **FR-010**: The config MUST carry a clearly marked placeholder for P3's `migrate-test` (Cloud Run Job, before
  `deploy-test`). No migration job is added.
- **FR-011**: Prod jobs MUST run only for tags matching `/^v\d+\.\d+\.\d+$/` (no branch), start with `hold-prod`
  (`type: approval`), and use context `cl-cms-prod`: `promote-image` → `deploy-prod` → `smoke-test-prod`.
  `promote-image` copies by digest from `$SOURCE_AR_REPO` to `$AR_REPO` only an image tagged `tested-<commit sha>`
  (set by `mark-tested` after `smoke-test-test` on `main`), and verifies the digest before adding the release tag.
  Anyone with write access can approve `hold-prod`; the restricted context makes the prod jobs fail for approvers
  outside its security group (QA follow-up T011, T012).
- **FR-012**: GCP login MUST be keyless (CircleCI OIDC → Workload Identity Federation → impersonate
  `$OIDC_SERVICE_ACCOUNT_EMAIL`), with token and credential files in a private temporary directory, never echoed
  and never under `set -x`. Every job that logs in to GCP MUST use a context.
- **FR-013**: Non-trivial shell MUST live in `scripts/ci/*.sh`; every script MUST pass `bash -n` and use
  `set -euo pipefail`.
- **FR-014**: `docs/deploy.md` MUST document the pipeline, jobs, context variables, IAM roles per identity, tool
  pins and promotion; the README MUST link to it.
- **FR-015**: All existing gates (typecheck, lint, test:coverage, build) MUST keep passing at every commit.

### Key Entities

- **Deploy env file** (`deploy/<env>.env.yaml`): flat `KEY: "value"` map of non-secret runtime settings, one per
  environment, reviewed in pull requests.
- **Image reference**: `$AR_REPO/api@sha256:<64 hex>`, the only form a deploy accepts.
- **Context**: a CircleCI context holding the environment's non-secret variables; `cl-cms-prod` is restricted to a
  security group.

## Success Criteria

### Measurable Outcomes

- **SC-001**: The committed pipeline config passes CircleCI's schema validation (or, if the CLI cannot validate, the
  YAML parses and the structure test passes).
- **SC-002**: 100% of the safety rules in FR-007 and FR-008 are covered by automated scenarios that run in `gates`.
- **SC-003**: A merge to `main` needs no manual step to reach test; a prod release needs exactly one approval.
- **SC-004**: No credential or token value appears in the repository, the CircleCI contexts or job logs.
- **SC-005**: An operator can configure the CircleCI contexts and IAM from `docs/deploy.md` and cms.md §7 alone.

## Assumptions

- The user completes cms.md §7 phase A (projects, registry, accounts, Workload Identity Federation, contexts) before
  the first `main` build; until then CircleCI builds on `main` fail at the GCP login, which is expected.
- The first successful `deploy-test` creates the Cloud Run service; the domain mapping (cms.md §7.8.3) comes after.
- The test registry path in `$AR_REPO` and the prod `$SOURCE_AR_REPO` share the Artifact Registry host
  (`us-central1-docker.pkg.dev`), or both hosts accept the deployer's access token.
- Nobody pushes a `v*` tag before phase C.
