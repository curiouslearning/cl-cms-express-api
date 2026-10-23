# Implementation Plan: GitHub Actions CI/CD, Releases and Controlled Deploys

**Branch**: `014-github-actions` | **Date**: 2026-10-21 | **Spec**: [spec.md](./spec.md)

## Summary

GitHub Actions replaces CircleCI: PR checks (now including `test:db` on a Postgres service); `develop` → `development`
(skipped until enabled); release-please on `main`; `Deploy release` on the tag for `test` (image built once, migrations,
public deploy by digest, smoke, `tested-<sha>`, rollback) and `production` (promotion by digest, migrations, deploy,
smoke, rollback). The tested shell in `scripts/ci/` does the work; four small scripts are added. CircleCI stays until
the first green GitHub deploy.

## Technical Context

**Language/Version**: Bash, GitHub Actions YAML; Node 22.23.3.
**Dependencies**: none added to `package.json`. Actions and tools pinned (research R7).
**Testing**: offline: `bash -n`, `shellcheck -x -P SCRIPTDIR`, actionlint, zizmor, the existing Gherkin suite
(`npm run test:coverage`, which runs the existing scripts against stubs and checks every `scripts/ci/*.sh` uses strict
mode and no tracing). The four new scripts were exercised against stub `gcloud`/`gh`/`npm`/`git` in a scratch harness
outside the repository; committed Gherkin scenarios for them are routed to express-api-dev (T012), because this agent
does not edit `src/`.
**Constraints**: keyless; no change to `src/`; existing script interfaces unchanged (FR-009).

## Constitution Check

| Principle | Status |
|---|---|
| I Feature architecture, II Types, IV Boundaries, V Persistence, VII Simplicity | No product code change |
| III Behaviour-driven tests | Existing scenarios stay green. New scripts: Gherkin scenarios routed to express-api-dev (T012) — a gap recorded here until then |
| VI Green build | `gates` runs lint, typecheck, test, build on every PR; required check |
| VIII Atomic commits | One commit per task |

## Workflows

| File | Trigger | Jobs (permissions) |
|---|---|---|
| `ci.yml` | `pull_request` → `develop`, `main`; `workflow_call` | `gates`, `test-db`, `ci-scripts`, `workflows` (`contents: read`) |
| `develop.yml` | push → `develop` | `ci`; `deploy-development` (env `development`, `id-token: write`, `if: vars.DEVELOPMENT_DEPLOY_ENABLED == 'true'`) |
| `release.yml` | push → `main` | `ci`; `release-please`; `start-test-deploy` (`actions: write`); `sync-develop` (`pull-requests: write`) |
| `deploy.yml` | `workflow_dispatch` (environment, version) on the tag | `check` (`contents: read`, `deployments: read`); `deploy` (env, `id-token: write`); `record-image` (`contents: write`, test only) |
| `dependabot.yml`, `release-please-config.json`, `.release-please-manifest.json` | | |

## Scripts

| Script | Change |
|---|---|
| `check-deploy-env.sh` | `development` accepted (test's rules) |
| `deploy-cloud-run.sh` | `development` accepted (behaves as test: superseded check, no rollback-by-tag) |
| `publish-image-once.sh` (new) | reuse `$AR_REPO/api:$CIRCLE_SHA1` by digest, else `publish-image.sh` (R2) |
| `migrate-db.sh` (new) | `db:migrate` through the connector from the env file's Cloud SQL target, or skip (R3) |
| `cloud-run-traffic.sh` (new) | `before` / `rollback <workspace>` (R4) |
| `check-release.sh` (new) | the release checks (same as the app's) |

## Environment matrix

| Environment | Trigger | Gate | Artifact | Steps |
|---|---|---|---|---|
| development | push to `develop` | CI + `DEVELOPMENT_DEPLOY_ENABLED` | image built in the job | publish → migrate → before → deploy public → smoke → rollback on failure |
| test | release created → `Deploy release` on the tag | `check` + `test` reviewer, `v*` tags | image built once per release (`publish-image-once.sh`), by digest | check env → publish once → migrate → before → deploy public → smoke → `tested-<sha>` → rollback on failure |
| production | manual `Deploy release` on the tag | `check` (test deployment success) + reviewers, no self-review, `v*` tags + `tested-<sha>` | the tested digest copied by crane | promote → migrate → before → deploy public → smoke → rollback on failure |

## Complexity Tracking

| Item | Why |
|---|---|
| Second WIF login (runtime account) in deploy jobs | Migrations must run as the database owner (runbook §2.2, §3.2); D5 |
| New scripts without committed Gherkin coverage | Scope: `src/` is express-api-dev's; T012 closes it |
