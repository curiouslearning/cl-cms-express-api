# Implementation Plan: CircleCI pipeline to Cloud Run

**Branch**: `007-circleci` (from `main` at `b165c6f`) | **Date**: 2026-10-07 | **Spec**: [spec.md](spec.md)

## Summary

Add `.circleci/config.yml` with `gates` on every branch, a test deployment on `main`
(`publish-image` → `deploy-test` → `smoke-test-test`, private during the mock phase) and a tag-only, approval-gated
prod path (`hold-prod` → `promote-image` → `deploy-prod` → `smoke-test-prod`). GCP login is keyless (CircleCI OIDC →
Workload Identity Federation). Shell lives in `scripts/ci/`, runtime settings in `deploy/<env>.env.yaml`, operator
documentation in `docs/deploy.md`. The safety rules (mock sign-in only when private, never in prod) are enforced by a
script that Gherkin scenarios exercise in `gates`.

## Technical Context

**Language/Version**: Bash (scripts), YAML (CircleCI 2.1); tests in TypeScript on Node ≥ 22.

**Primary Dependencies**: CircleCI images `cimg/node:22.23.3` and `cimg/gcp:2026.10.1` (Google Cloud CLI from
Google's apt repository, Docker CLI, Node), remote Docker `docker29`, `crane` v0.22.1 (go-containerregistry,
checksum-pinned). New dev dependency: `jest-junit` (CI test results).

**Storage**: N/A (no database yet; P3 adds `migrate-test`).

**Testing**: Jest + jest-cucumber. Scenarios read the committed config and env files, and run the scripts under
`bash` with a stub `gcloud` on `PATH` (no network, no GCP).

**Target Platform**: CircleCI cloud (Docker executor) → Google Cloud Run (managed), `us-central1`.

**Project Type**: web service (REST API); this feature adds delivery tooling only. No `src/` change.

**Constraints**: no secrets anywhere; no `set -x` near tokens; every job that logs in to GCP uses a context; prod inert
until phase C.

**Scale/Scope**: one service, two environments.

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | Pass. No application code changes; tooling lives outside `src/features`. Repository-level checks follow the existing pattern in `src/shared/runtime/__tests__/` (`container.service.feature`). |
| II. Strict types | Pass. New step files are strict TypeScript; no flag changes, no `any`. |
| III. BDD, test-first | Pass. Each task writes its Gherkin scenarios first and sees them fail (missing files or wrong behaviour) before adding the config or scripts. The scripts are tested through `bash` with a stub `gcloud`, so no network is used. |
| IV. Validated boundaries | Pass. The deploy env files are checked against the keys `loadEnv` reads, and the test env file must load through `loadEnv`; the scripts validate every input they read (context variables, image reference, env file lines). |
| V. Typed persistence | N/A. No tables. |
| VI. Green build gate | Pass, strengthened: CI now runs lint, typecheck, `test:coverage` and build on every branch. |
| VII. Simplicity | Pass. One new dev dependency (`jest-junit`, see Complexity Tracking). No orb: plain `gcloud` is more transparent than orb parameters (research R1). |
| VIII. Atomic commits | Pass. Four tasks, each green on its own (tasks.md). |

## Project Structure

### Documentation (this feature)

```text
specs/007-circleci/
├── spec.md, plan.md, research.md, quickstart.md, tasks.md
├── contracts/pipeline.md     # jobs, triggers, context variables, script inputs/outputs
└── checklists/requirements.md
```

### Source Code (repository root)

```text
.circleci/config.yml                      # T003
deploy/test.env.yaml, deploy/prod.env.yaml # T001
scripts/ci/
├── lib.sh                    # require_env, die (T001)
├── check-deploy-env.sh       # env file format + safety rules (T001)
├── gcp-auth.sh               # OIDC → WIF login (T002)
├── publish-image.sh          # build, push, record digest (T002)
├── deploy-cloud-run.sh       # safety check, deploy by digest, IAM check (T002)
├── smoke-test.sh             # identity token, /health/ready, private check (T002)
└── promote-image.sh          # crane copy by digest test → prod (T002)
src/shared/runtime/__tests__/
├── deploy-env.service.feature/.steps.ts       # T001
├── deploy-scripts.service.feature/.steps.ts   # T002
└── pipeline.service.feature/.steps.ts         # T003
docs/deploy.md, README.md                       # T004
package.json, package-lock.json                 # T003 (jest-junit)
```

**Structure Decision**: tooling at the repository root (`.circleci/`, `deploy/`, `scripts/ci/`), tests beside the
other repository-level runtime checks.

## Complexity Tracking

| Addition | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `jest-junit` dev dependency | CircleCI's test view and flaky-test detection need JUnit XML; the task asks for it if cheap | Jest has no built-in JUnit reporter; a hand-written reporter is more code to own |
| `crane` downloaded in `promote-image` | Copies an image between registries by digest without re-pushing layers through a Docker daemon | `gcloud artifacts docker tags add` cannot cross repositories; docker pull/tag/push may change the digest |

## API contract changes (for cl-cms-app)

None. No endpoint changes. The deployed test API is private during the mock phase.
