# Tasks: The refused-token audit scenario waits for its entries

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). The behaviour task sees the scenario fail first (red), here
with a mutation that is not committed, then fixes it. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (the team's default). Before each commit: `npm run typecheck`, `npm run lint` and the tests of the
files the commit touches (the audit-log API scenarios on mocks and on Postgres); a documents-only commit runs lint, the
`env-docs`, `developer-spec.service` and `architecture` tests and `npm run specs:check`. The full test (`typecheck`,
`lint`, `test:coverage`, `build`, `test:db`) runs once, on the head that is pushed.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1] Test. `test/support/api-steps.ts`: the step `I GET "<url>" until the response field "<path>" equals
  <json>` sends the GET and checks the field inside `eventually` (every 50 ms, up to 3 s). The scenario at
  `src/features/audit-log/__tests__/audit-log.publish.api.feature:122` reads the log with it. Red first: with
  `audit-log.service.ts`'s `record` waiting 300 ms before each write (not committed), the scenario as it is fails on
  mocks and on Postgres (`total` 0); with the step it passes; the mutation is undone and the audit-log scenarios pass
  on both runners.

## Phase 2: Living documents

- [X] T002 `docs/specs/TESTSPEC.md` section 47: the scenario reads the log again until both entries are there (they
  are written in the background); fragment `docs/specs/changes/160-testspec.md`. Counts unchanged.

## Phase 3: The end

The independent review's findings, if any, become tasks here, one commit each. The last task records the full test in
TESTSPEC section 42 (fragment `docs/specs/changes/160-testspec-42.md`, counts only, no commit id), before the run.

The independent review (a separate agent, read only) found three; each is its own task and commit.

- [X] T003 [US1] Review finding 1. The two entries carry one time (the test clock is fixed), so the list orders them by
  the order their inserts land, which background writes don't fix; and `findPage` lists and counts in two parallel
  queries, so one read can count 2 and list 1. After the wait, the scenario reads each kind on its own
  (`?kind=rollback`, then `?kind=publish`): one entry each, checked, no token text. Red first: with only the publish
  write delayed 300 ms (not committed), the scenario as it is fails on `items.0`; with the reads by kind it passes, on
  mocks and on Postgres. `spec.md`'s FR-001, acceptance scenario, edge cases and SC-001 corrected.
- [X] T004 Review finding 2. `docs/specs/TESTSPEC.md` section 47 also names the file's scenario "A bearer token is
  refused without waiting for the audit store" (the store never answers; still 403 at once); a second line in
  `160-testspec.md`.
- [X] T005 Review finding 3 (nit). The step parses the expected value once, before the wait, and its check shows the
  answer's status with the field: a malformed value fails at once, and a 401 or 500 shows as such after the wait.
- [ ] T006 TESTSPEC section 42: the full test of the branch, with its counts (fragment `160-testspec-42.md`), written
  before the run.

`PRD.md`, `DEVSPEC.md` and `UISPEC.md` are unchanged: R-54 and DEVSPEC section 40 already say a refused token's entry
is written without holding the 403.
