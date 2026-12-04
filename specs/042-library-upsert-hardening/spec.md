# Feature Specification: Library MCP upsert: pool headroom and test hardening

**Feature Branch**: `clt-163` (from `main` at `7e04829` on 2026-12-02; moved forward to `a8a7aa6` on 2026-12-03,
before any commit)

**Created**: 2026-12-03

**Status**: Draft

**Jira**: [CLT-163](https://curiouslearning.atlassian.net/browse/CLT-163) ("[CMS] F22 · Library MCP upsert: pool
headroom and test hardening (CLT-155 follow-up)"), epic CLT-154. Follows CLT-155: it amends spec
`021-library-mcp-tools` (FR-017, FR-019, User Story 4) and its research R19.

**Input**: CLT-163's five items and acceptance criteria, Miguel's comment of 2026-11-20, and the code built with
Bernhard on this branch (2026-12-02 and 2026-12-03), before this spec. **This spec describes exactly what that code
does.** Where a question is still open it keeps the code's current answer and is marked PIN (Clarifications).

## Overview

CLT-155's final review and QA left five small findings on `library_upsert_assets`'s apply path, none blocking. This
feature closes them without changing what a correctly sized deployment does:

1. **Start-up headroom.** The hard check stays (`PG_POOL_MAX <= 2 x MCP_UPSERT_CONCURRENCY` stops start-up). One step
   above it, a pool of exactly `2 x MCP_UPSERT_CONCURRENCY + 1` starts but leaves everything else one connection while
   imports run; start-up now logs one warning for it.
2. **The small-pool stall**, documented (option (b)): REST edits waiting on an apply's locked rows can take a very
   small pool's last connections; the apply's replan then waits `PG_POOL_CONNECT_TIMEOUT_MS` and rolls back, nothing
   written and nothing lost.
3. **Test proof** that the gate bounds the applies: a Postgres scenario that counts the applies' transactions and fails
   with the gate opened wide or with the original bug.
4. **Two nits**: the gate waiter's timer no longer keeps the process alive; the mock unit of work refuses a `try` unit
   while a `wait` unit holds the language, as Postgres does.
5. **Spec drift**: spec 021 states the apply gate, the try-lock CONFLICT and the `sortOrder` rule.

No new setting, dependency, migration or REST change; no other MCP tool changes.

## Ticket requirements mapping

| CLT-163 acceptance criterion | Where |
|---|---|
| Item 1: `PG_POOL_MAX >= 2c + 2` logs no warning | FR-001, US1 scenario 2 |
| Item 1: `2c < PG_POOL_MAX < 2c + 2` starts and logs one warning naming both values | FR-001, US1 scenario 1 |
| Item 1: `PG_POOL_MAX <= 2c` still fails; `PG_POOL_MAX=3` still starts | FR-002, US1 scenarios 3 and 4 |
| Item 1: `env.README.md` describes the warning | FR-003 (PIN P6, P7) |
| Item 2: the choice (a or b) recorded; if (b), the limitation, its 10 s timeout and the rollback documented | FR-007 (PIN P1) |
| Item 3: the pool scenario asserts peak connections `<= 2 x concurrency` and fails with the old bug | FR-006 (PIN P3) |
| Item 4: the waiter's timer is `unref()`'d, shown by a test | FR-004 |
| Item 4: the mock refuses a `try` unit while a `wait` unit holds the lock, with a test | FR-005 |
| Item 5: FR-017 to FR-019 state the gate, the try-lock CONFLICT and the `sortOrder` rule, each with an acceptance line | FR-008 |
| Backend gates pass, `test:db` included | SC-005 |
| Miguel's comment: add the flaky `library.upsert.busy` scenario as item 6? | Not added (PIN P4), SC-004 |

## Clarifications

### Session 2026-12-02 and 2026-12-03 (with Bernhard, while CLT-163 was built)

- Q: How are the open questions handled? → A: Each takes its simplest default inside the ticket's scope, marked PIN,
  and is reviewed with Bernhard after the first working version.
- **P1 (item 2, option (a) or (b))**: (b), document. Option (a) would read the replan through the apply's own
  connection, but the planner's reads go through four services on the pool (each asset type's `existing()`,
  `listAssets`, `phonics.listGraphemes`, the reference resolver, which step 2 also uses), far beyond the ticket's
  "under about 30 lines", and R19 already rejected forking the planner from the dry run's path. PIN.
- **P2 (item 1, how the warning is logged)**: once at start-up, at `warn`, through the server's real logger (the
  settings are loaded with an error-only logger, because `LOG_LEVEL` itself may be invalid). `loadEnv` stays pure and
  unchanged; `warnIfPoolIsTight(env, logger)` in `src/config/env.ts` logs it and `src/server.ts` calls it once. Postgres
  mode only, like the hard check. PIN.
- **P3 (item 3, what the assert counts)**: the test app's own connections that hold or wait for an import lock
  (`pg_locks`, advisory, joined to `pg_stat_activity` on the app pool's `application_name`), at most 1 at concurrency
  1. Not every busy connection: the tool also reads the language before the gate and the assets after it, on the same
  pool, and those reads can overlap the next apply. Not `pg_stat_activity`'s open transactions either: node-postgres
  sends a parameterised read in several protocol steps, so its `xact_start` precedes its `query_start` and it looked
  like a transaction (1 false failure in 10 runs before the switch). Each apply holds at most one read beside its
  transaction, so at most 1 import transaction is the measurable form of at most 2 x concurrency connections. PIN.
- **P4 (Miguel's flaky test)**: not added. It was fixed in `8813704` (CLT-203, merged in PR #17 on 2026-11-18, two days
  before the comment): the scenario had assumed `en` reached the gate first. SC-004 has the numbers. PIN (Bernhard
  tells Miguel).
- **P5 (where the spec work goes)**: item 5 edits spec 021; this folder is CLT-163's own record, as
  CLT-203 recorded its fix in spec 027. PIN.
- **P6 (`env.README.md` said `PG_POOL_MAX=3` on the test instance)**: corrected to the test VM's 5 (the 3 was the parked
  Cloud SQL setup) on the line that now documents the warning. PIN.
- **P7 (`docs/deploy.md` "Database")**: one sentence in "Database on the VM": the warning threshold and that 5 clears it
  at the default concurrency. The parked Cloud SQL section is unchanged. PIN.
- **The branch moved to the new `main`** (2026-12-03, Bernhard's choice): four merged pull requests (CLT-236,
  CLT-131, CLT-132, CLT-220) since `7e04829`; nothing was committed yet, so the branch fast-forwarded and the work was
  re-applied (three files shared with `main`: all merged without conflict). Spec numbers 038, 039 and 041 are on
  `main` and 040 on an open branch, hence 042.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Whoever sizes the pool is told when it leaves no headroom (Priority: P1)

The person who sets `PG_POOL_MAX` for an environment (the prod setup of CLT-217, for one) starts the API. A pool that
the hard check lets through but that leaves everything else one connection while imports run says so in the log.

**Why this priority**: the ticket's first item; the warning matters most when an environment is first configured.

**Independent Test**: load the settings as the server does, with a fake logger, for pools around the threshold.

**Acceptance Scenarios**:

1. **Given** Postgres mode with `PG_POOL_MAX` 3 and `MCP_UPSERT_CONCURRENCY` 1 (or 5 and 2), **When** the server
   starts, **Then** it logs exactly one `warn` line, "PG_POOL_MAX leaves one connection for everything else while
   library imports run", with `PG_POOL_MAX`, `MCP_UPSERT_CONCURRENCY` and `recommendedPoolMax` (4, or 6), and starts.
2. **Given** a pool of `2 x MCP_UPSERT_CONCURRENCY + 2` or more (4/1, 8/1, 6/2), or mock mode, **When** the server
   starts, **Then** it logs no warning.
3. **Given** `PG_POOL_MAX <= 2 x MCP_UPSERT_CONCURRENCY` (2/1, 4/2, 3/3), **When** the settings load, **Then** start-up
   fails as before, naming `MCP_UPSERT_CONCURRENCY`.
4. **Given** `PG_POOL_MAX=3` with the default concurrency, **When** the server starts, **Then** it starts, with the
   warning.

---

### User Story 2 - The gate is proven on a real pool, and the test doubles behave like Postgres (Priority: P1)

A developer changing the apply path runs the scenarios. They fail if applies stop being bounded by the gate, if the
gate's wait keeps the process alive, or if the mock lets through what Postgres refuses.

**Why this priority**: items 3 and 4; the ticket says the old small-pool scenario would still pass with the bug.

**Independent Test**: the pool feature on Postgres, the gate's service feature and the unit-of-work contract on the
mocks and on Postgres; each new check seen failing on a deliberate break.

**Acceptance Scenarios**:

1. **Given** a three-connection pool, concurrency 1 and four applies sent at once (two languages, each apply holding
   its transaction 100 ms), **When** they run, **Then** each applies or is refused with CONFLICT, and the app never
   has more than 1 import transaction open at once.
2. **Given** the same scenario with the gate opened wide (concurrency 4), or with the original bug put back (no gate
   and a waiting language lock), **When** it runs, **Then** it fails on that count (2, or 3).
3. **Given** a gate of size 1 with a work holding it, **When** a second work waits for its turn, **Then** the wait's
   timer does not keep the process alive (`hasRef()` is false), and the second work runs once the first finishes.
4. **Given** a unit that waited for the language lock and holds it, **When** a second unit asks for it without waiting
   (`try`), **Then** the second is refused as busy (`UnitBusyError`), on the mocks and on Postgres, and a third `try`
   unit runs once the first has ended.

---

### User Story 3 - The spec and the docs say what the apply does (Priority: P2)

A reader of spec 021, R19 or the tool catalogue learns the gate, the two CONFLICTs, the sound order and the small-pool
limitation without reading the code.

**Why this priority**: items 2 and 5: documentation, tests already cover the behaviour.

**Independent Test**: read spec 021 FR-017, FR-019 and User Story 4, R19's "Pool trade-off" and `docs/mcp-tools.md`
"The upsert workflow"; the statements agree, and each acceptance line names a covering scenario.

**Acceptance Scenarios**:

1. **Given** spec 021, **Then** FR-019 states the gate (concurrency, 15 s, CONFLICT "Another library import is running;
   try again shortly") and the try-lock CONFLICT ("An import for <language> is already running; try again shortly"),
   FR-017 the sound order (max + 1), and User Story 4 has an acceptance line for each (7 to 9).
2. **Given** R19 and the catalogue, **Then** both describe the small-pool stall, its `PG_POOL_CONNECT_TIMEOUT_MS` (10 s)
   wait, the rollback with nothing written, the retry, and why option (a) was not taken.

### Edge Cases

- A pool of exactly `2c + 1` is the only size that warns: anything smaller fails the hard check, anything from `2c + 2`
  up is quiet.
- An invalid `LOG_LEVEL` still fails start-up through the error-only logger; the warning comes after the real logger
  exists, so it is never lost to the error-only one.
- The stall needs REST edits of rows the apply locked, arriving between `lockExisting` and the end of step 2 (the
  replan and the reference check), numerous enough to take every connection the applies' transactions do not hold
  (`PG_POOL_MAX - 1` with one apply: 2 at a pool of 3, 4 at the test VM's 5).
- A failed `try` unit leaves no row in `pg_locks`, so a refused apply is never counted.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: In Postgres mode, when `2 x MCP_UPSERT_CONCURRENCY < PG_POOL_MAX < 2 x MCP_UPSERT_CONCURRENCY + 2`, the
  server MUST log exactly one `warn` line at start-up, "PG_POOL_MAX leaves one connection for everything else while
  library imports run", with the fields `PG_POOL_MAX`, `MCP_UPSERT_CONCURRENCY` and `recommendedPoolMax`
  (`2 x MCP_UPSERT_CONCURRENCY + 2`), through its real logger (PIN P2). No warning from `2c + 2` up or in mock mode.
- **FR-002**: The hard check is unchanged: `PG_POOL_MAX <= 2 x MCP_UPSERT_CONCURRENCY` stops start-up in Postgres mode,
  and the defaults (`PG_POOL_MAX` 8, `MCP_UPSERT_CONCURRENCY` 1) are unchanged.
- **FR-003**: `env.README.md` MUST describe the warning next to `PG_POOL_MAX` and `MCP_UPSERT_CONCURRENCY` and give the
  test VM's pool of 5 (PIN P6); `docs/deploy.md` "Database on the VM" MUST give the threshold and that 5 clears it
  (PIN P7); `.env.example`'s `MCP_UPSERT_CONCURRENCY` comment states the same rule.
- **FR-004**: The apply gate's waiter timer MUST be `unref()`'d, so a waiting apply never keeps the process alive.
- **FR-005**: The mock unit of work MUST refuse a `try` unit with `UnitBusyError` while any unit of that language holds
  its lock (a `wait` unit once its turn came, or a `try` unit), as `pg_try_advisory_xact_lock` does.
- **FR-006**: A Postgres scenario MUST show that applies on a three-connection pool at concurrency 1 never have more
  than 1 import transaction open at once, counted from `pg_locks` on the test app's own pool (PIN P3), and MUST fail
  with the gate opened wide and with the original bug (recorded in tasks.md). The existing small-pool scenario, with
  its REST read, is unchanged.
- **FR-007**: R19's "Pool trade-off" and `docs/mcp-tools.md` MUST record option (b) (PIN P1): the limitation, the
  `PG_POOL_CONNECT_TIMEOUT_MS` (10 s) wait, the rollback with nothing written and nothing lost, the `INTERNAL` answer
  and its `mcp tool failed` log line, the retry (with a new dry run when the edits changed the rows), and why option (a)
  was not taken.
- **FR-008**: Spec 021 FR-017 MUST state the sound order (max + 1, gaps kept; a new grapheme from 0), FR-019 the apply
  gate (concurrency, 15 s, CONFLICT) and the try-lock CONFLICT, each with an acceptance line in User Story 4, consistent
  with R19 and `docs/mcp-tools.md`.
- **FR-009**: No new environment variable, dependency, migration or REST change; no other MCP tool or contract changes
  (CLT-156 to CLT-161, CLT-158); ordered writes stay inside `UpsertAssetsWorkflow`, with no database triggers or model
  side effects.

### Key Entities

- **Apply gate** (`createApplyGate`, `library.upsert.gate.ts`): the process-wide queue in front of the apply's
  transaction; size `MCP_UPSERT_CONCURRENCY`, wait 15 s.
- **Import lock**: the transaction-scoped advisory lock `library-upsert:<language>`, taken with `try` by every apply.
- **The test app's own pool**: `poolMax` in `createTestContext`, tagged `application_name=cms-test-own-pool`
  (`OWN_POOL_APPLICATION_NAME`).

## Success Criteria *(mandatory)*

- **SC-001**: Start-up with pools of 3/1 and 5/2 logs one warning naming the values and 4/6; 4/1, 8/1, 6/2 and mock mode
  log none; 2/1, 4/2 and 3/3 still fail (7 new tests, the existing outline unchanged). Tried on the dev API: 3 warns
  then listens, 4 is quiet, 2 fails, 5 with concurrency 2 warns naming 6.
- **SC-002**: The new pool scenario passes 20 of 20 runs on Postgres; with the gate opened wide it fails 3 of 3
  ("Received: 2"); with the original bug it fails ("Received: 3").
- **SC-003**: Every new check fails on a deliberate break and passes again once it is undone: no `unref()`; the
  mock's old `try` bookkeeping; the warning's threshold off by one; the warning never logged.
- **SC-004**: `library.upsert.busy` (Miguel's comment): 200 of 200 runs passed on `7e04829` (100 mock, 50 mock on 2
  CPUs with one kept busy, 50 Postgres). With `es` forced to reach the gate first, the check from before `8813704` failed
  5 of 5 and the current one passed 5 of 5.
- **SC-005**: The full API checks pass on the final tree: typecheck, lint, `test:coverage` at 80% or more, build,
  `test:db` (tasks.md records the run).

## Assumptions

- The test VM runs one API container with `PG_POOL_MAX=5` (`cl-cms-infra-tofu/stack/api.env`), so it does not warn.
- Applies use the default concurrency 1 everywhere today.

## Out of Scope

- Option (a) for item 2 (reading the replan through the apply's connection).
- Miguel's proposed item 6 (already fixed; P4).
- Any change to the hard start-up check, the settings' defaults, other MCP tools or their contracts.
- Any new environment variable, dependency, migration, React or `cl-cms-infra-tofu` change.
