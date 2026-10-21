# Feature Specification: GitHub Actions CI/CD, Releases and Controlled Deploys

**Feature Branch**: `014-github-actions` (from `013-cloud-sql-connector` @ `5893672`)

**Created**: 2026-10-21

**Status**: Implemented (offline checks pass; awaiting QA, T012 and the first real runs)

**Input**: Orchestrator: "Move CMS CI/CD from CircleCI to GitHub Actions. The workflows build and deploy
cl-cms-express-api (API → Cloud Run) to the services the OpenTofu repos provision, with auto versioning, changelog
generation and standard deployment controls." Twin feature: cl-cms-app `011-github-actions`. Background:
`ai-workspaces/cms.md` §3, `ai-workspaces/cms-test-deploy-runbook.md` §3, §5, §8, §F (F2, F3), this repo's
`docs/deploy.md`, `.circleci/config.yml` and `scripts/ci/*.sh` (spec 007).

## Clarifications

### Session 2026-10-21 (answered by the devops agent; each is an assumption for the user to confirm)

- Q: Branch model? → A: `develop` (integration) and `main` (release), merge commits only; creating `develop` and making
  it the default branch is a user step (`contracts/github-settings.md`).
- Q: Which checks are required on PRs? → A: `gates` (npm ci, lint, typecheck, `test:coverage` with JUnit results,
  build, `docker build`), `test-db` (`npm run test:db` against a PostgreSQL 16 service container), `ci-scripts` (bash -n,
  shellcheck, the committed deploy env files through `check-deploy-env.sh`) and `workflows` (actionlint, zizmor).
- Q: Changelog? → A: This repository has **no** `CHANGELOG.md`, and its constitution does not require one (spec 004
  noted the same). release-please writes generated notes to each GitHub Release and bumps `package.json`
  (`skip-changelog: true`). Adding a curated changelog is decision D1 for the user (not recommended now).
- Q: What does a push to `develop` do? → A: CI, then a deploy to `development` only when the repository variable
  `DEVELOPMENT_DEPLOY_ENABLED` is `true`; otherwise that job is skipped (same reasoning as the app, research R4).
- Q: What is the release artifact? → A: The container image, **built once**: the first `test` deploy of a release
  builds it on the runner with Docker and pushes `$AR_REPO/api:<commit sha>` to the test registry, then every later step
  uses it **by digest**. A retried test deploy reuses the pushed image instead of building again
  (`publish-image-once.sh`). Production copies that digest into the production registry with crane
  (`promote-image.sh`), never rebuilding. The digest is attached to the GitHub Release as `cl-cms-api-image.txt`.
- Q: Test deploy access? → A: **Public** (runbook F3): the Firebase Hosting rewrite forwards `/api/**` without an
  identity token, so the service must allow `allUsers`. The public smoke test calls `/health/ready` on the Cloud Run URL
  (`/health` is not rewritten). `check-deploy-env.sh` keeps refusing a public deploy while mock sign-in is on, so test
  deploys succeed only once `deploy/test.env.yaml` has the literal Cloud SQL and Firebase values (runbook F2,
  express-api-dev).
- Q: Migrations? → A: Before every deploy, when the environment's `deploy/<env>.env.yaml` names a Cloud SQL instance,
  the job runs `npm run db:migrate` through the Cloud SQL connector **as the runtime service account** (keyless, a
  second WIF login), never seeds or resets. With a mock env file it is skipped. Migrations must stay compatible with the
  previous release, because a rollback only moves traffic (Drizzle has no down migrations, runbook §3.5).
- Q: Rollback? → A: The job records the revision serving all traffic before deploying; if the smoke test (or anything
  after the deploy) fails, it moves all traffic back to that revision, but only while the revision it deployed is still
  the one serving, and checks the result.
- Q: Test and production triggers, gates, concurrency, credentials, CircleCI? → A: As in the app (spec 011): release
  created → `Deploy release` dispatched on the tag → `test` reviewer; production by hand on the tag with the version
  typed again, after `check-release.sh` confirms the newest `test` deployment succeeded and `promote-image.sh` finds
  `tested-<sha>`; one deploy per environment, never cancelled; OIDC → WIF only; CircleCI kept until the first green
  GitHub deploy.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every pull request is checked (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a PR into `develop` or `main`, **Then** `gates` runs `npm ci`, `npm run lint`, `npm run typecheck`,
   `npm run test:coverage` (JUnit results kept as an artifact), `npm run build` and `docker build` of the Dockerfile
   for `linux/amd64` (as `.circleci/config.yml:41-79`).
2. **Given** the same PR, **Then** `test-db` runs `npm run test:db` against a PostgreSQL 16 service container pinned by
   digest, with `DATABASE_URL=postgres://cms:cms@localhost:5432/cms`.
3. **Given** the same PR, **Then** `ci-scripts` runs `bash -n` and `shellcheck -x` (`-P SCRIPTDIR`) on
   `scripts/ci/*.sh`. (The committed env files are already checked by `deploy-env.service.feature` in `gates`.)
4. **Given** the same PR, **Then** `workflows` runs actionlint and zizmor (pinned, checksum-verified).
5. Workflows have top-level `permissions: {}`, SHA-pinned third-party actions, and checkouts without credentials
   unless a job must fetch from the private repository.

### User Story 2 - Integration deploys to development, or skips cleanly (Priority: P2)

1. **Given** a push to `develop`, **Then** CI runs, and `deploy-development` runs only if CI passed and
   `DEVELOPMENT_DEPLOY_ENABLED` is `true`.
2. **Given** the flag is on, **Then** it publishes the image, migrates (if Cloud SQL), deploys `development` public by
   digest with `deploy/development.env.yaml`, smoke-tests and rolls back on failure.
3. **Given** the flag is on but a variable or `deploy/development.env.yaml` is missing, **Then** the job fails naming it.

### User Story 3 - Releases are versioned and noted automatically (Priority: P1)

1. **Given** Conventional Commits on `main`, **Then** release-please keeps a release PR with the next version in
   `package.json`/`package-lock.json`.
2. **Given** the release PR is merged, **Then** the tag `vX.Y.Z` and a GitHub Release with generated notes exist, the
   workflow dispatches `Deploy release` for `test` on the tag, and opens (or reuses) a PR merging `main` into `develop`.

### User Story 4 - Test deploys a release behind a reviewer, with migration and rollback (Priority: P1)

1. **Given** `Deploy release` for `test`, **Then** `check` refuses a ref that is not the tag named by the version, a
   non-SemVer version, or a tag whose commit is not on `main`.
2. **Given** a reviewer approves, **Then** `deploy` checks `deploy/test.env.yaml` for `public` access, publishes the
   image once (or reuses it), migrates when the env file names Cloud SQL, records the serving revision, deploys by digest
   (`deploy-cloud-run.sh test public <max>`), smoke-tests `/health/ready` publicly and marks the image
   `tested-<sha>`.
3. **Given** the smoke test fails after a deploy, **Then** traffic returns to the previously serving revision and the
   job fails; with no previous revision it says so and fails.
4. **Given** a later commit already serves test, **Then** the deploy is skipped as superseded
   (`deploy-cloud-run.sh:80-121`), nothing is smoke-tested or marked, and the release cannot be promoted.
5. The run shows a GitHub deployment to `test` with the service URL; `cl-cms-api-image.txt` (registry path by digest)
   is attached to the release once.

### User Story 5 - Production promotes the tested image (Priority: P1)

1. **Given** `Deploy release` for `production`, **Then** `check` also refuses a version whose newest `test` deployment
   is not `success`.
2. **Given** a `production` reviewer (not the person who started it) approves, **Then** `promote-image.sh` copies
   `tested-<sha>` by digest into the production registry and tags it `vX.Y.Z`, migrations run, and the image is
   deployed public, smoke-tested and rolled back on failure. `deploy/prod.env.yaml` with mock sign-in on is refused
   before anything is copied (as today).

### User Story 6 - The setup is documented (Priority: P2)

1. `docs/deploy.md` describes the GitHub Actions pipeline, variables, settings, release/promote/rollback and migrations.
2. `contracts/infra-contract.md` lists the WIF provider, mapping, condition, service accounts and roles, including the
   migration identity.

### Edge Cases

- The release PR updated with `GITHUB_TOKEN` gets no CI run; see the app spec and `contracts/github-settings.md` §4.
- First deploy of an environment (no service): created by the deploy; nothing to roll back to; Hosting's rewrite
  needs it public (`api_public`, infra) before the SPA deploys.
- A migration that fails stops the job before the deploy; the serving revision is untouched.

## Requirements *(mandatory)*

- **FR-001**: PR checks `gates`, `test-db`, `ci-scripts`, `workflows`, reusable through `workflow_call`.
- **FR-002**: Least privilege permissions and keyless login (as spec 011 FR-002); no key, token or project number in
  the repository.
- **FR-003**: SHA-pinned actions with version comments; Dependabot for `github-actions` against `develop`; the
  PostgreSQL service image pinned by digest.
- **FR-004**: One image per release, built once, deployed and promoted by digest; its reference attached to the release.
- **FR-005**: GitHub environments `development`, `test`, `production` with deployment URLs; concurrency per environment,
  never cancelling an in-progress deploy.
- **FR-006**: Rollback to the previously serving revision on failure after a deploy, only when the deployed revision
  still serves all traffic.
- **FR-007**: `db:migrate` as the runtime account before deploying when the env file names Cloud SQL; skipped
  otherwise; `DATABASE_URL` never set in the job.
- **FR-008**: `check-deploy-env.sh` and `deploy-cloud-run.sh` accept `development` with test's rules (mock sign-in only
  when private; never the prod rules).
- **FR-009**: The existing scripts keep their CircleCI variable names (`CIRCLE_SHA1`, `CIRCLE_TAG`) and behaviour; the
  workflows set those names explicitly. Renaming them is part of the CircleCI retirement.
- **FR-010**: Secrets never reach logs (no `set -x`, tokens via files, inputs through `env:`).

## Success Criteria *(mandatory)*

- **SC-001**: actionlint and zizmor report nothing; `bash -n` and `shellcheck -x` pass; `npm run typecheck`, `lint`,
  `test:coverage` pass at every commit.
- **SC-002**: (first real runs) the digest in production equals the digest test smoke-tested.
- **SC-003**: (first real runs) a forced smoke failure in test leaves the previous revision serving.

## Decisions for the user (implemented behind the recommendation)

- **D1 Changelog**: no CHANGELOG here (none exists, the constitution doesn't ask for one); GitHub Release notes are the
  record. Alternative: start a curated one as in the app.
- **D3 First version**: manifest `0.1.0`, so the first release is `0.2.0` (or `Release-As: 1.0.0`); optional
  `bootstrap-sha`.
- **D4 Release token**: GitHub App recommended (as the app).
- **D5 Migration identity**: the deploy job impersonates the runtime account to migrate (recommended now; simplest, no
  image change). Alternative: a Cloud Run Job running migrations from the image (needs the migration runner in the
  image).
- **D6 Deployers**: split web and API deployers (contract §3).

## Out of scope

- Infra changes (contract only), GitHub settings, CircleCI retirement, `deploy/test.env.yaml` values (F2) and the
  cookie rename (F1) (express-api-dev), Gherkin scenarios for the new scripts (routed to express-api-dev: this agent may
  not edit `src/`).
