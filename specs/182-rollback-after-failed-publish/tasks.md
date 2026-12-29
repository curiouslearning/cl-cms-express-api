# Tasks: Roll back to the live revision after a later attempt

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/rollback.md](contracts/rollback.md)

**Tests**: required by the constitution (Principle III). The behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode at each commit (typecheck, lint, the touched folders' tests; documents: lint and the tests that read
them). The full gates run once, before T006, as asked for this branch.

## Format: `[ID] [Story] Description`

No setup or foundational phase: no dependency, table or shared code is added.

---

## Phase 1: User Stories 1 and 2 (P1, P2): one condition decides both

**Independent test**: `npx jest src/features/revisions`.

- [X] T001 [US1, US2] The rule. Scenarios first in `src/features/revisions/__tests__/revisions.service.feature`: rolling back
  to the live revision is accepted after a publish that was not recorded, a rollback that was not recorded, a publish
  that stopped part-way, an attempt past the 10-minute limit and a publish refused before writing (US1, 1 to 5); it is
  refused with nothing attempted after it, and while an attempt runs (US2, 1 and 2); a step for a rollback without
  warnings in `revisions.service.steps.ts`. In `revisions.rollback.api.feature`: a publish stops part-way, the rollback
  to the live revision answers 201 and every file has the new number (mocks and Postgres). Seen red, then `rollback` in
  `src/features/revisions/revisions.service.ts` refuses only when the target is the newest revision; the comments there
  and on `RollbackTargetLiveError` (`revisions.errors.ts`) say so.

## Phase 2: The contract's wording (FR-006)

- [X] T002 `docs/openapi.yaml` (`rollbackRevision`: the description and the 409), the `revisions_get_status` description
  in `src/features/revisions/mcp/revisions.tools.ts`, and `docs/mcp-tools.md`: the live revision can be rolled back to
  when a later attempt exists.

## Phase 3: Living documents

- [X] T003 [P] `docs/specs/DEVSPEC.md` 25.1 (the route's errors), 25.2 step 7 and 25.4; fragment
  `docs/specs/changes/182-devspec.md`.
- [X] T004 [P] `docs/specs/PRD.md` R-34; fragment `docs/specs/changes/182-prd.md`.
- [X] T005 [P] `docs/specs/TESTSPEC.md` section 24 (what the new scenarios check, and where); fragment
  `docs/specs/changes/182-testspec.md`. Counts are the stamp's.

`UISPEC.md` is unchanged: the API serves no screen.

## Phase 4: The end

- [X] T006 The full gates' results: fragment `docs/specs/changes/182-testspec-42.md`.

## Phase 5: The independent review

- [X] T007 (API-1) What a rollback leaves behind: a scenario in `revisions.service.feature` where the failed publish adds a
  language, whose file stays in the bucket while the restored index does not list it; DEVSPEC 25.4, PRD R-34 and
  TESTSPEC section 24 say so. The behaviour does not change, so the scenario passes as soon as it is written.
- [ ] T008 (API-3) `docs/openapi.yaml`: the summary of `rollbackRevision` no longer says "earlier".
- [ ] T009 The full gates' results after T008: `docs/specs/changes/182-testspec-42.md`.

API-2 (an attempt that was taken over can still write after the rollback) is left for its own issue.

## Dependencies

T001, then T002, then T003 to T005 in any order, then T006. T001 alone is the MVP. T007 to T009 follow the review, in order.
