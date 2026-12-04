# Implementation Plan: Library MCP upsert: pool headroom and test hardening

**Branch**: `clt-163` (from `main` at `7e04829`; moved forward to `a8a7aa6` before any commit) | **Date**: 2026-12-03 |
**Spec**: [spec.md](spec.md)

**Jira**: [CLT-163](https://curiouslearning.atlassian.net/browse/CLT-163)

**Input**: [spec.md](spec.md); spec `021-library-mcp-tools` (FR-017 to FR-019, research R19); the code built on this
branch before this plan.

## Summary

Five small items on `library_upsert_assets`'s apply path, one pull request. Production code changes in three places:
a start-up warning (`warnIfPoolIsTight` in `src/config/env.ts`, called once from `src/server.ts`), `unref()` on the
apply gate's waiter timer, and the mock unit of work's `try` bookkeeping. The rest is tests (a Postgres scenario that
counts the applies' import transactions, a gate scenario, a unit-of-work contract scenario, the warning's scenarios)
and documentation (spec 021, R19, `docs/mcp-tools.md`, `env.README.md`, `docs/deploy.md`, `.env.example`). No
migration, no new setting or dependency, no REST change.

## Technical Context

**Language/Version**: TypeScript (strict, `exactOptionalPropertyTypes`), Node.js >= 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle over node-postgres; nothing added

**Storage**: Postgres 16 or the mocks; no schema change

**Testing**: Jest + jest-cucumber. `src/config/__tests__/env.feature` (the warning, through `loadEnvOrExit` and
`warnIfPoolIsTight` with a fake logger); `library.upsert.gate.service.feature` (the timer, through Node's `hasRef()`);
`src/shared/data/__tests__/batch-writes.feature` (one contract, run on the mocks by `batch-writes.steps.ts` and on
Postgres by `batch-writes.db.steps.ts`); `library.upsert.pool.mcp.db.feature` (Postgres only, `test:db`), with its
steps in `test/support/mcp-steps.ts`.

**Target Platform**: the CMS API (`POST /api/mcp`, start-up)

**Project Type**: web service

**Performance Goals**: none new; the warning is one comparison at start-up

**Constraints**: no change to the hard check, the defaults or other tools; ordered writes stay in
`UpsertAssetsWorkflow`; the test app's pool tag is test code only

**Scale/Scope**: about 300 lines, most of them tests and docs

## Constitution Check

| Principle | Status |
|---|---|
| I. Feature-driven | PASS. The gate and its test stay in the library feature; the warning sits with the setting it checks (`src/config/env.ts`); the unit of work stays in `src/shared/data/` |
| II. Strict types | PASS. No `any`; `warnIfPoolIsTight` takes `Pick<Env, …>` and `Pick<Logger, 'warn'>` |
| III. BDD, test-first | PASS. Every item has scenarios (spec SC-001 to SC-003). The code was built first, in pieces with the product owner, and each new check was seen to fail on a deliberate break, then pass |
| IV. Validated boundaries | PASS. The settings are still validated by `loadEnv`, unchanged; the warning reads the validated values |
| V. Typed persistence | PASS. No schema change |
| VI. Green build | typecheck, lint and the touched suites (mocks and Postgres) at every piece; the full checks on the final tree (tasks.md) |
| VII. Simplicity | PASS. One small function and one call for the warning; no new state outside the mock's lock count; option (a) not taken (spec P1) |
| VIII. Atomic commits | PASS. One task = one commit (tasks.md), each checked on its own tree |

## Project Structure

### Documentation (this feature)

```text
specs/042-library-upsert-hardening/
├── spec.md
├── plan.md
├── quickstart.md          # try the warning locally; run the new scenarios
├── checklists/
│   └── requirements.md    # the specification quality checklist
└── tasks.md
specs/021-library-mcp-tools/spec.md       # FR-017, FR-019, User Story 4 scenarios 7 to 9, a clarification
specs/021-library-mcp-tools/research.md   # R19 "Pool trade-off": the warning, the small-pool stall, option (a)
```

No `research.md`, `data-model.md` or `contracts/`: the ticket asks for the design choice in spec 021's research (R19,
amended above), and no data or tool contract changes (as in specs 013 and 018, which have none either).

### Source Code

```text
src/config/env.ts                         # warnIfPoolIsTight; MCP_UPSERT_CONCURRENCY's comment
src/server.ts                             # warnIfPoolIsTight(env, logger) once, after the real logger
src/config/__tests__/env.feature          # 7 tests: warns, quiet, 3 still starts
src/config/__tests__/env.steps.ts
src/features/library/mcp/library.upsert.gate.ts                       # timer.unref()
src/features/library/__tests__/library.upsert.gate.service.feature    # the timer doesn't hold the process
src/features/library/__tests__/library.upsert.gate.service.steps.ts
src/shared/data/unit-of-work.ts                                       # the mock counts every unit holding a language
src/shared/data/__tests__/batch-writes.feature                        # try refused behind wait (mocks and Postgres)
src/shared/data/__tests__/batch-writes.contract.ts                    # holdThenTry, "still waiting" instead of a hang
src/features/library/__tests__/library.upsert.pool.mcp.db.feature     # one import transaction at a time
test/support/mcp-steps.ts                 # the import-transaction count (pg_locks) and its check
test/support/test-app.ts                  # OWN_POOL_APPLICATION_NAME on the own pool's URL
docs/mcp-tools.md                         # the warning; the small-pool stall
docs/deploy.md                            # "Database on the VM": the threshold, 5 clears it
env.README.md                             # PG_POOL_MAX (5 on the VM, the warning); MCP_UPSERT_CONCURRENCY
.env.example                              # MCP_UPSERT_CONCURRENCY's comment
```

**Structure Decision**: no new files outside this folder; each change sits next to the code or setting it concerns.

## Complexity Tracking

None.
