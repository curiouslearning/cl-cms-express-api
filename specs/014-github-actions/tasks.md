---
description: "Task list for GitHub Actions CI/CD, releases and controlled deploys"
---

# Tasks: GitHub Actions CI/CD, Releases and Controlled Deploys

**Input**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [contracts/](./contracts/)

**Tests**: the existing Gherkin suite (which runs the CI scripts against stubs) passes at every commit with
`npm run typecheck`, `npm run lint`, `npm run test:coverage`. New scripts: `bash -n`, `shellcheck -x -P SCRIPTDIR`, and a
stub harness outside the repo (recorded in each commit body); committed scenarios are T012 (express-api-dev).

## Phase 1: Scripts

- [X] T001 [US2] `check-deploy-env.sh` and `deploy-cloud-run.sh` accept `development` (test's rules)
- [X] T002 [US4][US5] `scripts/ci/cloud-run-traffic.sh before|rollback <workspace>`
- [X] T003 [US4] `scripts/ci/publish-image-once.sh <workspace>`
- [X] T004 [US4][US5] `scripts/ci/migrate-db.sh <env-file>`
- [X] T005 [US4][US5] `scripts/ci/check-release.sh <test|production> <version>`

## Phase 2: Workflows

- [X] T006 [US1] `.github/workflows/ci.yml` and `.github/dependabot.yml`
- [X] T007 [US3] `.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`
- [X] T008 [US4][US5] `.github/workflows/deploy.yml`
- [X] T009 [US2] `.github/workflows/develop.yml`

## Phase 3: Docs

- [ ] T010 [US6] `docs/deploy.md`: GitHub Actions pipeline, variables, migrations, release/promote/rollback; CircleCI
  kept until the first green GitHub deploy
- [ ] T011 Check every task's gates and the spec's acceptance scenarios; mark the spec status

## Routed (not done by the devops agent)

- [ ] T012 (express-api-dev) Gherkin scenarios in `src/shared/runtime/__tests__/` for `cloud-run-traffic.sh`,
  `publish-image-once.sh`, `migrate-db.sh`, `check-release.sh` and the `development` environment of
  `check-deploy-env.sh`/`deploy-cloud-run.sh`, with the stubs `deploy-scripts.service.steps.ts` already has (plus a
  stub `gh` and `npm`); and a `pipeline`-style static check of `.github/workflows/` if wanted

## Later (not in this feature)

- Retire CircleCI after the first green GitHub deploy: `.circleci/`, `gcp-auth.sh`, the `CIRCLE_*` names (with their
  scenarios), `pipeline.service.feature`, the CircleCI WIF provider and contexts.
