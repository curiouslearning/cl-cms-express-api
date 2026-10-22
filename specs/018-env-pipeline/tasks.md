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
- [ ] T003 `scripts/ci/request-test-deploy.sh`: clone cl-cms-infra-tofu and run its `propose-pin.sh api` (token from the
      repo secret `INFRA_REPO_TOKEN`, through an askpass helper)
- [ ] T004 Workflows: `ci.yml` on push to `main` adds `publish-image` (Environment `test`, keyless,
      `publish-image-once.sh`) → `request-test-deploy`; `dev.yml` fail-closed placeholder; `docs/deploy.md` and README
      describe the model

**Follow-up for express-api-dev** (product tests; not changed here, so the retired CircleCI pieces stay, inert):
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
