---

description: "Tasks for spec 042, library MCP upsert: pool headroom and test hardening (API)"
---

# Tasks: Library MCP upsert: pool headroom and test hardening (API)

**Jira**: [CLT-163](https://curiouslearning.atlassian.net/browse/CLT-163)

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Prerequisites**: branch `clt-163` from `main` (`7e04829`, moved forward to `a8a7aa6` before any commit).

**How this feature was built**: CLT-163 was built first, in four pieces with the product owner (an assessment and
plan, with the flaky-test numbers; the start-up warning and the two nits; the small-pool stall documented and the pool
test; then spec 021 and this spec), each tried locally; this spec was written from that code. The tasks below record
it as delivered, one task per item, not redone task by task.

**Tests**: MANDATORY (constitution Principle III). Each task lists its scenarios and the deliberate break each new check
was seen to fail on.

## Format: `[ID] [P?] [Story] Description`

- **[Story]**: the user story (US1 to US3)

## Commits (constitution Principle VIII)

- One task = one commit: the task's code, its tests and its docs. typecheck, lint and the task's suites pass on each
  commit's own tree.
- Subject: `<type>(library-mcp): <TaskID> <imperative summary> (CLT-163)`; body line:
  `Spec: specs/042-library-upsert-hardening/tasks.md#<TaskID>`; trailer `Refs: CLT-163`.
- No file belongs to two tasks.

---

## Phase 1: Spec

- [X] T001 Spec artifacts: `specs/042-library-upsert-hardening/` (spec, plan, quickstart, requirements checklist,
  tasks), one `docs(library-mcp)` commit.

## Phase 2: User Story 1 - the start-up warning (P1)

- [X] T002 [US1] Item 1, the pool headroom warning (FR-001 to FR-003; PIN P2, P6, P7), one `feat(library-mcp)` commit.
  - `src/config/env.ts`: `warnIfPoolIsTight(env, logger)` logs one `warn` line, "PG_POOL_MAX leaves one connection for
    everything else while library imports run", with `PG_POOL_MAX`, `MCP_UPSERT_CONCURRENCY` and `recommendedPoolMax`,
    when the pool is below `2 x MCP_UPSERT_CONCURRENCY + 2` in Postgres mode; `MCP_UPSERT_CONCURRENCY`'s comment
    names it. `loadEnv` and the hard check are unchanged.
  - `src/server.ts`: one call, right after the real logger is made.
  - Docs: `env.README.md` (`PG_POOL_MAX`: 5 on the test VM, the hard limit and the warning, the parked Cloud SQL
    setup's 3; `MCP_UPSERT_CONCURRENCY` points to it), `docs/deploy.md` ("Database on the VM"), `.env.example`.
  - Scenarios: `src/config/__tests__/env.feature` (+ `env.steps.ts`): "A pool that fits the library imports with
    nothing to spare starts with one warning" (3/1, 5/2), "PG_POOL_MAX 3 with the default import concurrency still
    starts, with the warning", "A pool with room to spare, or mock mode, starts without a warning" (4/1, 8/1, 6/2,
    mock): 7 tests. The existing "could starve the pool" outline still fails 2/1, 4/2, 3/3.
  - Breaks seen failing: the threshold off by one (`>` for `>=`: 2 tests); the warning never logged (3 tests).
  - Tried on the dev API: pool 3 warns then listens; 4 is quiet; 2 fails at start-up as before; 5 with concurrency 2
    warns naming 6.

## Phase 3: User Story 2 - the nits and the pool proof (P1)

- [X] T003 [US2] Item 4, the two nits (FR-004, FR-005), one `fix(library-mcp)` commit.
  - `src/features/library/mcp/library.upsert.gate.ts`: `timer.unref()` on the waiter's timer.
  - `src/shared/data/unit-of-work.ts`: `createMockUnitOfWork` counts every unit holding a language (a `wait` unit once
    its turn came, a `try` unit at once) and refuses a `try` unit of a held language with `UnitBusyError`.
  - Scenarios: `library.upsert.gate.service.feature` (+ steps) "A work waiting for its turn does not keep the process
    alive" (the wait's timer reports `hasRef()` false; the work runs once the first finishes);
    `src/shared/data/__tests__/batch-writes.feature` "A unit that asks for the language lock without waiting is refused
    while a waiting unit holds it", run on the mocks and on Postgres. In `batch-writes.contract.ts` both lock scenarios
    share `holdThenTry`, and a second unit that queues instead of being refused shows as "still waiting" after 1 s
    rather than hanging the test.
  - Breaks seen failing: no `unref()` ("Expected: false, Received: true"); exactly the old mock (a `wait` unit not
    counted): only the new scenario fails ("Received: ran").

- [X] T004 [US2] Item 3, the pool proof (FR-006; PIN P3), one `test(library-mcp)` commit.
  - `test/support/test-app.ts`: `OWN_POOL_APPLICATION_NAME` (`cms-test-own-pool`) on the own pool's URL.
  - `test/support/mcp-steps.ts`: "the app's import transactions are counted" samples, every few ms, the own pool's
    connections that hold or wait for an advisory lock (`pg_locks` joined to `pg_stat_activity`); "the app never had
    more than N import transactions open at once" stops the count and checks 0 < peak <= N.
  - Scenario: `library.upsert.pool.mcp.db.feature` "Applies on a three-connection pool run one import transaction at a
    time, so at most 2 x MCP_UPSERT_CONCURRENCY connections": pool 3, concurrency 1, each apply holding its
    transaction 100 ms, four applies at once (en, en, es, es). The existing small-pool scenario is unchanged.
  - Runs on Postgres (2026-12-02): 20 of 20 pass. An info copy that also counted busy connections: 5 of 5, peak 1
    import transaction and 2 busy connections each time.
  - Breaks seen failing (copies outside the repo): the gate opened wide (concurrency 4 on the pool of 3) fails 3 of 3,
    "Expected: <= 1, Received: 2"; the original bug (no gate, a waiting language lock, as before `de8927b`) fails,
    "Received: 3", with two older pool scenarios.
  - A first version counted `pg_stat_activity`'s open transactions and failed 1 run in 10 with the gate working: a
    parameterised read's `xact_start` comes before its `query_start` (node-postgres's extended protocol). Replaced by the
    lock count (spec P3).

## Phase 4: User Story 3 - the docs and spec 021 (P2)

- [X] T005 [US3] Item 2, the small-pool stall documented, option (b) (FR-007; PIN P1), one `docs(library-mcp)` commit.
  - `specs/021-library-mcp-tools/research.md` R19 "Pool trade-off": the warning next to the hard check; "Known
    limitation: REST edits waiting on locked rows" (the window, how many edits it takes, the 10 s wait, the rollback,
    `INTERNAL` and its `mcp tool failed` line, the retry, the check below); "Option (a), not taken" and why.
  - `docs/mcp-tools.md` "The upsert workflow": the warning in the gate paragraph; a short paragraph on the stall.
  - Checked before it was written (2026-12-02, a throwaway scenario in a copy outside the repo): on a pool of 3, two
    REST edits of a word held behind an apply's lock made the replan wait for the test pool's 5 s connect timeout
    (5.1 s); the apply answered `INTERNAL`, wrote nothing, and both edits answered 200. The log line was `mcp tool
    failed` with drizzle's "Failed query"; pg-pool's `database pool exhausted` exists only on the Cloud SQL path, so
    the docs don't promise it.

- [X] T006 [US3] Item 5, spec drift (FR-008), one `docs(library-mcp)` commit.
  - `specs/021-library-mcp-tools/spec.md`: FR-017 (the sound order: max + 1, gaps kept, a new grapheme from 0), FR-019
    (the gate: concurrency, 15 s, CONFLICT; the start-up check and warning; the try-lock CONFLICT), User Story 4
    scenarios 7 to 9, and a 2026-12-03 clarification naming the covering scenarios (`library.upsert.busy.mcp.feature`,
    `library.upsert.pool.mcp.db.feature`, `library.upsert.apply.mcp.feature`).

## Dependencies

T001 first (the spec the others cite). T002 to T006 touch different files and can be committed in any order; they
are committed in task order.

## Verification

- **Piece checks** (2026-12-02, on `7e04829` + the work): typecheck and the whole lint pass. On the mocks:
  `src/config`, `src/features/library`, `src/features/mcp`, `src/shared/data`: 69 suites, 910 tests, all pass. On
  Postgres: `batch-writes` and every `library.upsert` suite: 5 suites, 64 tests, all pass.
- **Miguel's flaky test** (spec SC-004): 200 of 200 runs of `library.upsert.busy` passed; with `es` forced to reach the
  gate first, the pre-`8813704` check failed 5 of 5 and the current one passed 5 of 5.
- **Full checks** on the final tree (`a8a7aa6` + the work, 2026-12-03, `api-checks.sh`, 45 minutes): typecheck, lint,
  `test:coverage` 4105 of 4105 (227 suites; statements 95.54%, branches 87.79%, functions 92.6%, lines 96.97%;
  `src/config` 100% of statements, `src/features/library/mcp` 96.97%), build, `test:db` 2178 of 2178 (124 suites,
  42 minutes; repositories at 97.18% of statements): all pass. Before it, on the same tree, a focused Postgres run of
  `batch-writes`, `library.upsert`, `language-apps` and `src/features/mcp/` (the suites sharing `mcp-steps.ts`): 16
  suites, 194 tests, all pass.

## Analysis

| Requirement | Tasks |
|---|---|
| FR-001, FR-002, FR-003 | T002 |
| FR-004, FR-005 | T003 |
| FR-006 | T004 |
| FR-007 | T005 |
| FR-008 | T006 |
| FR-009 | T002 to T006 (no new setting, dependency, migration or REST change; no other tool touched) |

No requirement without a task, no task without a requirement, no conflict with the constitution (plan.md).
