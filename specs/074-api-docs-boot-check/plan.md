# Implementation Plan: API docs up to date, and a CI boot check

**Branch**: `074-api-docs-boot-check` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/074-api-docs-boot-check/spec.md`

## Summary

Add `scripts/ci/boot-check.sh` (build, start `node dist/server.js` with `DATA_SOURCE=mock`, poll `/health/live` and
`/health/ready` for 200, stop with SIGTERM, require exit 0), tested with stub `npm`, `node` and `curl` commands in a
new `boot-check.service.feature` next to the existing CI-script scenarios, and run it in the `gates` job in place of
the plain `npm run build` step (a workflow scenario pins that). Then correct the OpenAPI preamble and the README, and
update the PRD (R-37, R-44, R-45), DEVSPEC (34.1, 36) and TESTSPEC (5, 35, 43).

## Technical Context

**Language/Version**: bash (the `scripts/ci/` scripts); TypeScript 6 / Node 22 for the step definitions

**Primary Dependencies**: none new; `curl` on the runner (preinstalled on `ubuntu-24.04`)

**Storage**: N/A (the server runs on in-memory mocks; uploads go to a temporary folder)

**Testing**: Jest + jest-cucumber with stub commands on `PATH` (the `deploy-scripts.service` pattern via
`test/support/bash.ts`); `shellcheck` and `actionlint` run in CI (`ci-scripts`, `workflows` jobs), not installed here

**Target Platform**: GitHub Actions `ubuntu-24.04`; also runs on macOS and WSL for a local check

**Project Type**: web service (CI tooling and documents only)

**Performance Goals**: the boot adds a few seconds to `gates` (the build already ran there)

**Constraints**: no new CI job; actions stay pinned by commit; no network in tests

**Scale/Scope**: one script, one feature file, one workflow step, two documents, three spec documents

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
|---|---|
| I. Feature-Driven Architecture | No feature folder changes; CI scripts live in `scripts/ci/`, their tests in `src/shared/runtime/__tests__/` as today. Pass |
| II. Strict Type Safety | Step definitions are strict TypeScript; no `any`. Pass |
| III. Test-First | The boot-check scenarios and the workflow scenario are written first and seen to fail. No network: the stubs answer. Pass |
| IV. Validated Boundaries | The script validates its settings (port, timeout are positive integers) and fails with one line. Pass |
| V. Typed Persistence | Not touched. Pass |
| VI. Green Build Gate | This change implements the "MUST boot and serve `/health`" rule in CI. Pass |
| VII. Simplicity | No new dependency; `curl` and bash only; the build runs once. Pass |
| VIII. Atomic Commits | One commit per task; fast mode as the user asked (`Gates (fast mode): …` in each body). Pass |

Re-checked after design: unchanged, Pass.

## Project Structure

### Documentation (this feature)

```text
specs/074-api-docs-boot-check/
├── plan.md
├── research.md
├── quickstart.md
├── contracts/boot-check.md   # the script's command-line contract
├── checklists/requirements.md
└── tasks.md
```

No `data-model.md`: nothing is stored.

### Source Code (repository root)

```text
scripts/ci/boot-check.sh                                   # new
src/shared/runtime/__tests__/boot-check.service.feature    # new
src/shared/runtime/__tests__/boot-check.service.steps.ts   # new
src/shared/runtime/__tests__/workflows.service.feature     # + one scenario
.github/workflows/ci.yml                                   # gates: build step → boot check
docs/openapi.yaml                                          # preamble only
README.md                                                  # Operations, Backfilling packs, public content
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md                 # living documents
```

**Structure Decision**: follow the existing CI-script layout; a separate feature file keeps the publish scenarios
(and their stubs) unchanged and limits merge conflicts with other branches.

## Complexity Tracking

None.
