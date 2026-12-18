# Implementation Plan: Split the Postgres test job across four runners

**Branch**: `131-shard-test-db` | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/131-shard-test-db/spec.md` (Git Issue #131)

## Summary

`test-db` (median 21 minutes, 143 files run one at a time) becomes a four-shard matrix job, `test-db-shard`, each
shard with its own `postgres:16.14` service and running `npm run test:db -- --shard=<i>/4 --coverageThreshold='{}'`
(threshold off), keeping its `coverage/db/coverage-final.json` as an artifact. The job `test-db` keeps its name: it
needs the shards, runs unless the run was cancelled, fails unless they all succeeded, downloads the four reports and
runs `npm run test:db:merge-coverage`, which merges them with `istanbul-lib-coverage` and applies the threshold read
from `jest.db.config.ts`. `publish-image` keeps needing `test-db`. Local `npm run test:db` is not touched.

## Technical Context

**Language/Version**: TypeScript 6 on Node 22 (script run with `tsx`); GitHub Actions YAML

**Primary Dependencies**: Jest 30 (`--shard`, `--coverageThreshold`), `istanbul-lib-coverage` 3.2.2 and
`@types/istanbul-lib-coverage` 2.0.6 (already in the lock file through Jest; now declared, exact),
`actions/upload-artifact` v7.0.2 (already pinned), `actions/download-artifact` v8.0.2 (pinned by commit
`9000827ccba6bdab643e8b6fd33ac0654aef8333`)

**Storage**: N/A (each shard's throwaway Postgres database, as today)

**Testing**: Gherkin scenarios via jest-cucumber: `workflows.service.feature` (reads `ci.yml`) and a new
`coverage-merge.service.feature` (the merge script's logic, and `package.json`/`jest.db.config.ts` unchanged)

**Target Platform**: GitHub-hosted `ubuntu-24.04` runners; locally the gate containers (`node:22-bookworm-slim`)

**Project Type**: web service (CI change only)

**Performance Goals**: pull request wait about 8 minutes (from about 20): estimate from the #80 audit, measured on
the first CI run

**Constraints**: every test still runs; the global 80% threshold still applies to the whole Postgres suite; a failed
shard must keep the image from being published; actionlint and zizmor (`--min-severity=low`) stay clean

**Scale/Scope**: 143 test files, 36/36/36/35 per shard (`jest --listTests --shard=i/4`)

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | No feature code changes; the scripts live in `scripts/` next to `scripts/db.ts` |
| II. Strict types | The merge logic is typed with `istanbul-lib-coverage`'s types; no `any` |
| III. BDD, test-first | Workflow and merge scenarios written first and seen red (T001, T002), then the workflow and the script |
| IV. Validated boundaries | The script checks its arguments and refuses a wrong report count |
| V. Typed persistence | No schema change. Its sentence naming CI's `test-db` job is reworded (PATCH amendment 1.7.1, T004) |
| VI. Green build | Fast mode per commit; full gates once before the pull request |
| VII. Simplicity | One matrix, one merge job, one small script; no new package in the tree |
| VIII. Atomic commits | One commit per task |

Post-design re-check: no violation. The constitution's CI list (`gates`, `test-db`, `ci-scripts`, `workflows`) stays
true because the merge job keeps the name `test-db`.

## Project Structure

### Documentation (this feature)

```text
specs/131-shard-test-db/
├── spec.md, plan.md, research.md, quickstart.md, tasks.md
├── contracts/ci-test-db.md   # the jobs, their names, needs and commands
└── checklists/requirements.md
```

No `data-model.md`: no data or entity changes.

### Source Code (repository root)

```text
.github/workflows/ci.yml                                # test-db-shard (matrix 1..4) + test-db (merge, gate)
scripts/coverage-merge.ts                               # merge reports, check a threshold (pure, tested)
scripts/merge-db-coverage.ts                            # entry: npm run test:db:merge-coverage -- <dir> <count>
package.json, package-lock.json                         # script + istanbul-lib-coverage (exact, dev)
src/shared/runtime/__tests__/workflows.service.feature  # + steps: shard matrix, merge job
src/shared/runtime/__tests__/coverage-merge.service.feature (+ .steps.ts)
.specify/memory/constitution.md                         # Principle V sentence, 1.7.0 → 1.7.1
docs/specs/DEVSPEC.md, docs/specs/TESTSPEC.md           # CI sections
```

**Structure Decision**: scripts sit in `scripts/` like `scripts/db.ts` (checked by `tsc` and ESLint through
`tsconfig.json`'s `include`); their tests sit with the other CI tests in `src/shared/runtime/__tests__/`.

## Complexity Tracking

None.
