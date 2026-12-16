# Tasks: Rollback that cannot be recorded says to roll back again

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md)

**Tests**: required by the constitution (Principle III). The behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for by the user for this work). Before each commit: `npm run typecheck`, `npm run lint`
and the tests of the files the commit touches; a documents-only commit runs lint and the `env-docs`,
`developer-spec.service` and `architecture` tests. The full gates (`typecheck`, `lint`, `test:coverage`, `test:db`)
run once before the pull request.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [ ] T001 [US1, US2] The rollback's message. In `src/features/revisions/__tests__/revisions.service.feature`, the
  scenario "A rollback whose revision cannot be recorded…" asserts the message "The files of revision 1 were put back,
  but the rollback could not be recorded. Roll back to revision 1 again to record it.", that it does not mention
  "Publish again", and that rolling back to revision 1 again, the database working again, answers revision 4, a
  rollback of 1 (new steps in `revisions.service.steps.ts`). The publish scenario keeps asserting "Publish again to
  record it." Seen red, then `PublishNotRecordedError` (`revisions.errors.ts`) takes `rollbackOf: number | null` and
  `run` passes it through `notRecorded` (`revisions.service.ts`). `docs/openapi.yaml`: the rollback operation's 503
  description says a rollback's `PUBLISH_NOT_RECORDED` advises rolling back to the same revision again.

## Phase 2: Living documents

- [ ] T002 `docs/specs/DEVSPEC.md`: 25.2 step 7 says a rollback's answer advises rolling back to the same revision
  again, not publishing; the version, date and one change-log line.
- [ ] T003 `docs/specs/TESTSPEC.md`: the section 24 note for the rollback scenario, the counts in section 1 and the
  full-gate results in section 42; the version, date and one change-log line.

PRD and UISPEC: unchanged (no requirement wording names this message; the API serves no screen).
