# Tasks: 018-env-pipeline

**Input**: cl-cms-infra-tofu `docs/ENV-PIPELINE.md` and `specs/004-env-pipeline/tasks.md` (the design and the infra
side: the pin pull request, the VM deploy, `mark-tested`). CI only: no product code or product test changes.

Branch `chore/env-pipeline`: `016-migration-rollback` at `ad9cea4` (the API revision test runs), plus a merge of
`014-github-actions` (the GitHub Actions base; also merged into `017-schema-builder`). GitHub Actions only; only test
builds or deploys. One commit per task; typecheck, lint, test:coverage and build pass before each. An earlier CircleCI
draft is kept as `chore/env-pipeline-circleci` (superseded, not to be merged).

- [X] T001 This task list
- [X] T002 Remove 014's Cloud Run release flow (`deploy.yml`, `release.yml`, `develop.yml`, release-please config and
      manifest, `cloud-run-traffic.sh`, `migrate-db.sh`, `check-release.sh`); CI on pull requests into `main` only;
      Dependabot targets `main`; the CircleCI workflows switched off (`when: false`; the file stays, product tests read
      it)
- [X] T003 `scripts/ci/request-test-deploy.sh`: clone cl-cms-infra-tofu and run its `propose-pin.sh api` (token from the
      Environment secret `INFRA_REPO_TOKEN` of `test`, through an askpass helper)
- [X] T004 Workflows: `ci.yml` on push to `main` adds `publish-image` (Environment `test`, keyless,
      `publish-image-once.sh`) → `request-test-deploy`; `dev.yml` fail-closed placeholder; `docs/deploy.md` and README
      describe the model

- [X] T005 Retire CircleCI: delete `pipeline.service.feature` + `.steps.ts` and `.circleci/config.yml`; replace them
      with `workflows.service.feature` on `.github/workflows/ci.yml` (`publish-image`, `request-test-deploy`) and
      `dev.yml` (fail-closed placeholder); drop the remaining CircleCI mentions (follow-up 1)
- [X] T006 Retire the Cloud Run scripts `gcp-auth.sh`, `deploy-cloud-run.sh`, `smoke-test.sh`, `mark-tested.sh`,
      `promote-image.sh`, `install-crane.sh` and their scenarios; `publish-image.sh` and `publish-image-once.sh` read
      `GITHUB_SHA`, `GITHUB_SERVER_URL` and `GITHUB_REPOSITORY` (script, scenarios and `ci.yml` together) (follow-up 2)
- [X] T007 Retire the Cloud Run env files: delete `deploy-env.service.feature` + `.steps.ts`,
      `scripts/ci/check-deploy-env.sh` and `deploy/{test,prod}.env.yaml`; `src/config/env.ts` and the docs stop naming
      them (follow-up 3)
- [X] T008 This follow-up section: it says the retired CircleCI and Cloud Run pieces were removed in T005-T007
- [X] T009 Scenarios for `request-test-deploy.sh` in `deploy-scripts.service.feature`: each missing input (`INFRA_REPO`,
      `INFRA_REPO_TOKEN`, the workspace `image-ref`, `GITHUB_SHA`), a malformed `INFRA_REPO`, a malformed `GITHUB_SHA`,
      and the happy path running the infra clone's `scripts/ci/propose-pin.sh api <ref> <sha>` (stub `git`). The
      malformed-SHA scenario found a defect: the script now refuses a `GITHUB_SHA` that is not a commit hash before
      cloning
- [X] T010 `ci.yml` follows cl-cms-infra-tofu 004 T009/T013: `publish-image` logs in as the publisher
      (`GCP_PUBLISHER_SERVICE_ACCOUNT`, registry writer only); `request-test-deploy` checks out with `fetch-depth: 0` and
      passes `GITHUB_TOKEN`, so `propose-pin.sh` can refuse a commit that is not main's tip or is older than the pin
- [X] T011 After merging `origin/main` (the squash merges of PR #1 and #2, which carry 017-schema-builder), remove
      again what the merge brought back of T002 and T005-T007: `.circleci/config.yml`, `deploy.yml`, `develop.yml`,
      `release.yml`, the release-please config and manifest, `deploy/{test,prod}.env.yaml`, the Cloud Run scripts
      (`check-deploy-env.sh`, `check-release.sh`, `cloud-run-traffic.sh`, `deploy-cloud-run.sh`, `gcp-auth.sh`,
      `install-crane.sh`, `mark-tested.sh`, `migrate-db.sh`, `promote-image.sh`, `smoke-test.sh`) and
      `pipeline.service.feature` / `deploy-env.service.feature` with their steps

**Follow-up for express-api-dev** (done: follow-up 1 in T005, 2 in T006, 3 in T007; the retired CircleCI and Cloud Run
pieces below are gone, not inert):
1. `src/shared/runtime/__tests__/pipeline.service.feature` + `.steps.ts`: delete the feature (it pins
   `.circleci/config.yml`: workflows `api` and `release-prod`, contexts, serial groups). Optionally replace it with
   scenarios on `.github/workflows/ci.yml`: `publish-image` needs `gates` and `test-db`, runs only on push to `main`, in
   Environment `test`, with `id-token: write`; `request-test-deploy` needs `publish-image`; `dev.yml` logs in to nothing.
   Then delete `.circleci/config.yml`.
2. `src/shared/runtime/__tests__/deploy-scripts.service.feature` + `.steps.ts`: delete the scenarios for
   `gcp-auth.sh`, `deploy-cloud-run.sh`, `smoke-test.sh`, `mark-tested.sh`, `promote-image.sh`, `install-crane.sh`, then
   delete those scripts. Keep the "every CI script" scenario and `publish-image.sh`'s (still used, via
   `publish-image-once.sh`); rename its `CIRCLE_SHA1`/`CIRCLE_REPOSITORY_URL` inputs to `GITHUB_SHA` and
   `GITHUB_SERVER_URL`/`GITHUB_REPOSITORY` in the script, its scenarios and `ci.yml` together.
3. `src/shared/runtime/__tests__/deploy-env.service.feature` + `.steps.ts`: delete with `scripts/ci/check-deploy-env.sh`
   and `deploy/{test,prod}.env.yaml` (Cloud Run env files); keep `deploy/test-vm.env.example` and its loadability test.
   `src/config/env.ts:39`'s comment then stops naming `check-deploy-env.sh`.
- [X] T012 `docs/deploy.md` names the publisher variable as `ci.yml` reads it (`GCP_PUBLISHER_SERVICE_ACCOUNT`, not `GCP_SERVICE_ACCOUNT`)
- [X] T013 `request-test-deploy` runs in Environment `test`, so `INFRA_REPO_TOKEN` is an Environment secret of `test` (main only), not a repo secret; `docs/deploy.md` updated
- [X] T014 The workflows scenario asserts `request-test-deploy` runs in Environment `test` (it said "should not use an Environment", contradicting T013); the "not use an Environment" step is removed
