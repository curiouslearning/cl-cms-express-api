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

- [ ] T002 `docs/specs/TESTSPEC.md` section 47: the scenario reads the log again until both entries are there (they
  are written in the background); fragment `docs/specs/changes/160-testspec.md`. Counts unchanged.

## Phase 3: The end

The independent review's findings, if any, become tasks here, one commit each. The last task records the full test in
TESTSPEC section 42 (fragment `docs/specs/changes/160-testspec-42.md`, counts only, no commit id), before the run.

`PRD.md`, `DEVSPEC.md` and `UISPEC.md` are unchanged: R-54 and DEVSPEC section 40 already say a refused token's entry
is written without holding the 403.
