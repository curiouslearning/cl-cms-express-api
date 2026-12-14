---

description: "Tasks for writes that finish or fail cleanly (Git Issue #71)"
---

# Tasks: Writes that finish or fail cleanly (Git Issue #71)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [contracts/answers.md](contracts/answers.md)

**Prerequisites**: plan.md, spec.md

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

**Gates**: typecheck, lint, `test:coverage` and `test:db` at every task commit, `test:db` on a throwaway Postgres 16.
How they run (one after another as in #72, or #43's arrangement) is Bernhard's choice before piece 2's commits
(research R10). `develop`'s 36 failing Postgres tests are proven `develop`'s own before the first commit, and Bernhard
decides how to commit with them.

**Red before green**: every task changes behaviour, so its new scenarios fail on the code before it (research R8).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US6)
- Include exact file paths in descriptions

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, its `docs/openapi.yaml` lines if any, and its `[X]` in
  this file.
- typecheck, lint, test:coverage and test:db MUST pass at every task commit; `git revert <sha>` undoes exactly one task.
- Subject: `<type>(half-done-writes): <TaskID> <imperative summary>`; body lines:
  `Spec: specs/071-half-done-writes/tasks.md#<TaskID>`, `Part of curiouslearning/cl-cms-express-api#71` and the
  `Co-Authored-By` line. Author: Bernhard Cena.
- Spec artifacts are committed as `docs(half-done-writes): ...` before the first task commit. No squashing or
  rewriting task commits before review.

## Living documents (constitution, "Living Specs (SDAD) and Spec Kit")

- `DEVSPEC.md` (T007), `TESTSPEC.md` (T008): one task and one commit each, in this order, after the code.
- `PRD.md` and `UISPEC.md` are unchanged (plan, Living documents).
- Change-log author: `Bernhard Cena`.

## Phase 1: Setup

None: no dependency, configuration or migration.

## Phase 2: Foundational

None: each fix stands alone.

## Phase 3: User Story 2 - Removing a user answers that they are removed (P1) — piece 2

- [X] T001 [P] [US2] Catch a failed clean-up when removing a user (FR-006, FR-007). Commit type `fix`.
  - `src/features/users/users.service.ts` `remove`: `onRemoved(email)` caught like `reactivate` (lines 80-82), the
    failure passed to `onCleanupFailed`; the port's comment covers removal and re-add.
  - `src/app.ts`: the warning reads "a removed or re-added user's old tokens and sessions were not deleted (they are
    refused)".
  - `docs/openapi.yaml` `deleteUser`: the removal stands if deleting the tokens and sessions fails.
  - Test first, `src/features/users/__tests__/users.service.feature` (+ steps if needed): "A removal whose clean-up
    fails still removes the user, and reports the failure" (the removal resolves, the user is not found afterwards,
    the failure is reported once for the email). Seen failing before the change.

## Phase 4: User Story 5 - A forced version delete answers the service's value (P3) — piece 2

- [ ] T002 [P] [US5] Forward the service's `publicFilesKept` (FR-012; Bernhard's decision, 2026-12-14). Commit type
  `fix`.
  - `src/features/content-items/content-items.routes.ts:134`: `publicFilesKept: result.publicFilesKept`.
  - `docs/openapi.yaml` (`deleteContentItemVersion`'s 200): `publicFilesKept: { type: boolean }`, true whenever the live
    revision uses the version.
  - Test first: a scenario where the references say the live revision uses the version and no recent revision does
    (a fake), so the service reports `false`; the forced delete's answer carries `false`. In the
    `content-items.delete.*` features, over the harness that can reach the route with fake references. Seen failing
    before the change. `content-items.delete.api.feature`'s "With force, …" keeps answering `true`.

## Phase 5: User Story 6 - An empty language change asks for no rebuild (P3) — piece 2

- [ ] T003 [P] [US6] Answer an empty language PATCH without a write or a rebuild (FR-013, FR-014). Commit type `fix`.
  - `src/features/languages/languages.service.ts` `update`: an empty patch returns `get(code)` (404 for an unknown
    code) and calls no `onChange`.
  - Tests first: `languages.service.feature` (`{}` and `{"displayName": ""}`: the language unchanged, no rebuild;
    an unknown code 404; a real change, one rebuild) and `languages.api.feature` (`PATCH /api/languages/en` with `{}`:
    200 and the rebuild request id unchanged). Seen failing before the change.

**Checkpoint**: piece 2 of 4 shown to Bernhard (`ISSUE-71/try-it.md`; the quickstart's empty PATCH on the dev API).

## Phase 6: User Story 1 - Publish says what happened when its revision can't be recorded (P1) — piece 3

- [ ] T004 [US1] Record and answer a publish whose revision can't be recorded (FR-001 to FR-005). Commit type `fix`.
  - `src/features/revisions/revisions.errors.ts`: `PublishNotRecordedError` (503 `PUBLISH_NOT_RECORDED`, details
    `{revision, written, indexWritten: true, liveChanged: true}`, contract's message).
  - `src/features/revisions/revisions.service.ts` `run`: on a throw from `finish`, log it (as now), record `failed`
    once with the error, the files and the summary; then answer by `fail`'s result (research R1's table).
  - `src/shared/http/__tests__/contract.feature`: the revisions codes list gains `PUBLISH_NOT_RECORDED`;
    `docs/openapi.yaml`: the Error schema's code list, publish's 503 and rollback's.
  - Tests first, `revisions.service.feature` (+ steps): the scenario "A database error while recording a written
    publish is logged with its number" turned around (503, revision `failed` with the code, its files and summary, a
    new publish starts at once); both records fail (503, still `running`, two log lines naming it); recorded after all
    (201); taken over meanwhile (409 `PUBLISH_TAKEN_OVER`, `indexWritten: true`); a rollback the same as the first.
    Seen failing before the change.

## Phase 7: User Story 3 - An app PATCH with a schema saves all or nothing (P1) — piece 3

- [ ] T005 [US3] Write an app's schema version and its change in one transaction (FR-008, FR-009). Commit type `fix`.
  - `src/features/apps/apps.repository.ts`: a write taking the app's id, its patch, and optionally a version to save
    (row, base revision, options); it answers the app, `not-found`, `taken`, `engine-taken`, or the version's refusal.
  - `apps.repository.postgres.ts`: one transaction: `writeSchemaVersion(tx, …)` (unchanged), then the app's update in
    the same `tx`; wrapped like `updateApp` so a taken name or engine rolls both back.
  - `apps.repository.mock.ts`: in one tick: the change's refusals, then its own `insertSchemaVersion` (unchanged), then
    the change.
  - `apps.schema-versions.service.ts`: rule 1 and the save outcome mapping shared with `apps.service.ts` `updateApp`,
    which calls the new write.
  - Tests first: `apps.repository.feature` with `.contract.ts` (mock and Postgres): a change refused by a taken name,
    a taken engine, or a missing app stores no version; a refused version leaves the app unchanged; both together
    store both. `apps.api.feature`: a name or engine taken at the moment of writing leaves no new version (a
    repository that changes in between); both fine; a schema equal to the latest saves no version and renames. Seen
    failing before the change.

## Phase 8: User Story 4 - A refused gameplay document PATCH stores nothing (P2) — piece 3

- [ ] T006 [US4] Check a document PATCH before adopting the previous release's write (FR-010, FR-011). Commit type
  `fix`.
  - `src/features/apps/apps.service.ts` `updateContent`: the body rule, the language, the name in the resulting
    language (`listContents`), the legacy path, the target revision, `basedOnVersionId` and, with data, the data and
    its references, before `adoptBeforeWrite`; a language change alone's live version and references after it.
  - Tests first, `apps.startup.api.feature` (where the previous release's writes are set up), on the mocks and on
    Postgres: each refusal of FR-010 on a document the previous release edited leaves its versions unchanged; a
    language change alone on a document without a version still adopts first. "A write adopts the previous
    release's last edit first" keeps passing. Seen failing before the change.

**Checkpoint**: piece 3 of 4 shown to Bernhard.

## Phase 9: Living documents — piece 4

- [ ] T007 Update `docs/specs/DEVSPEC.md`: 10.2 (remove: a failed clean-up is reported, 204), 12.2 (an empty update
  changes nothing and asks for no rebuild), 16.1 (the forced delete's `publicFilesKept`), 19.3 (the app PATCH
  writes both or neither; the document PATCH checks before adopting, and the two refusals that can follow it), 25.1
  (503 `PUBLISH_NOT_RECORDED` for publish and rollback), 25.2 step 7 (the record failure); version, date, change log.
- [ ] T008 Update `docs/specs/TESTSPEC.md`: the counts of the touched features (sections 8, 11, 15, 18, 24, 31),
  section 1's totals, 39 where a requirement's row gains a feature, 42's pass count of the last full gates; version,
  date, change log.

## Phase 10: Review — piece 4

- An independent QA agent (started on Bernhard's yes) checks every acceptance scenario and the gates; each finding
  becomes a task from T009 on, its own commit.

## Dependencies & Execution Order

- T001, T002, T003 depend on nothing and touch different features.
- T004 depends on nothing. T005 → T006: both change `apps.service.ts`.
- T007 → T008, after T001 to T006: T008 counts the final scenarios.
- Bernhard's pieces: T001 to T003 (piece 2); T004 to T006 (piece 3); T007, T008, the QA review and its tasks (piece 4).

## Analysis (2026-12-14, before the code)

| Requirement | Task | Scenarios |
|---|---|---|
| FR-001 to FR-004 (record failure, publish and rollback) | T004 | `revisions.service.feature` |
| FR-005 (the code in the contract) | T004 | `contract.feature` (the revisions codes) |
| FR-006, FR-007 (removal) | T001 | `users.service.feature`; refusal of leftovers: existing `mcp.wiring.mcp.feature`, `session.api.feature` |
| FR-008, FR-009 (app PATCH) | T005 | `apps.repository.feature` (mock, Postgres); `apps.api.feature` (existing deprecated-schema scenarios keep passing) |
| FR-010, FR-011 (document PATCH) | T006 | `apps.startup.api.feature` |
| FR-012 (`publicFilesKept`) | T002 | `content-items.delete.*` |
| FR-013, FR-014 (empty language PATCH) | T003 | `languages.service.feature`, `languages.api.feature` |

Findings:

- No requirement without a task; no task without a requirement.
- MEDIUM, settled: the brief put `docs/openapi.yaml` in the DEVSPEC task; `contract.feature` requires the revisions
  codes in the Error schema at T004's own commit, so each code task carries its OpenAPI lines (plan, Complexity
  Tracking).
- MEDIUM, settled: the two product questions (the forced delete's answer, the checks before the adoption); Bernhard
  chose the defaults on 2026-12-14, which T002 and T006 build.
- LOW: the issue names R-07 and R-22 where the PRD files a language edit under R-06 and a gameplay document under R-24;
  the spec names both. No wording changes.
- LOW: T006 adds a name read before the adoption, which the brief's list of moved checks didn't name; without it a
  taken name, the likeliest refusal of a rename, still leaves an adopted version.
- No CRITICAL or HIGH finding.
