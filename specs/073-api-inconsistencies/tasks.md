---

description: "Tasks for the small API inconsistencies (Git Issue #73)"
---

# Tasks: Small API inconsistencies (Git Issue #73)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/changed-answers.md](contracts/changed-answers.md)

**Prerequisites**: plan.md, spec.md. Bernhard answered Q1 to Q3 on 2026-12-14 ("Use the defaults"; spec,
Clarifications).

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

**Gates**: full gates at every task commit: `npm run typecheck`, `npm run lint`, `npm run test:coverage` and
`npm run test:db`, each on the task's own tree, `test:db` on a throwaway Postgres 16. `develop`'s own failures: plan,
Gates.

**Red before green**: T001 to T004 fail first. T005 is proven by breaking the reader on purpose; T006 by equal suite and
test counts (research R7).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US6)
- Include exact file paths in descriptions

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- typecheck, lint, test:coverage and test:db MUST pass at every task commit; `git revert <sha>` undoes exactly one task.
- Subject: `<type>(api-inconsistencies): <TaskID> <imperative summary>`; body lines:
  `Spec: specs/073-api-inconsistencies/tasks.md#<TaskID>` and `Part of curiouslearning/cl-cms-express-api#73`.
- Spec artifacts are committed as `docs(api-inconsistencies): ...` before the first task commit. No squashing or
  rewriting task commits before review.

## Living documents (constitution, "Living Specs (SDAD) and Spec Kit")

- `DEVSPEC.md` (T007), `TESTSPEC.md` (T008): one task and one commit each, in this order, after the code.
- `PRD.md` and `UISPEC.md`: expected unchanged; T007 checks the PRD and the pull request names both "unchanged".
- Change-log author: `Bernhard Cena`.

## Phase 1: Setup

None: no dependency or configuration.

## Phase 2: User Story 3 - A language row written without a status is a draft (P3), first

**Why first**: its commit moves `rollback.db` and `scripts.db` to the new head, so the later commits' Postgres runs
don't carry `develop`'s stale head expectations (research R8).

- [X] T001 [US3] Default `languages.status` to `draft` (FR-008, FR-009). Commit type `fix`.
  - Before writing: check whether `develop` has fixed its 36 failing Postgres tests; if so, merge `origin/develop`
    first.
  - Test first: `src/features/languages/__tests__/languages.defaults.db.feature` (and its steps): a row written without
    a status reads `draft`, script `Latin`, direction `ltr`; its description no longer speaks of the image before
    statuses. Seen failing before the change.
  - `src/features/languages/languages.schema.ts`: `statusColumn('status', languageStatus, 'draft')`, its comment.
  - `npm run db:generate -- --name language-status-draft` in the gate container: `drizzle/0035_language-status-draft.sql`,
    `drizzle/meta/0035_snapshot.json`, `drizzle/meta/_journal.json`. Hand-written
    `drizzle/down/0035_language-status-draft.sql` (header; `SET DEFAULT 'active'`; no guard).
  - `src/shared/db/__tests__/rollback.db.feature` and `scripts.db.feature`: head `0035_language-status-draft`; the
    rolled-back lists start `0035_language-status-draft, 0034_session-token-expiry, 0033_ui_texts, …`; a scenario that
    rolls `0035` back and applies it again (default `active`, then `draft`, no flag). The old usage-line row
    (#95) is left unless Bernhard asks.
  - Older test problems this brings out (Bernhard's yes, 2026-12-14): every seeded scenario that rolls back past
    `0034` first removes the seeded MCP tokens (new step "the MCP tokens are removed"), whose end dates (#70) the
    down of `0034` guards; `migrations.service.feature` asks every committed down to be reversible, no longer to
    name at least one guard (a guard is still needed for whatever a down destroys, which the same scenario's
    check enforces).
  - `docs/migrations.md`: the new migration and its down.

## Phase 3: User Story 1 - The app's schema fetch time is right on every path (P1)

- [X] T002 [US1] Make the schema fetch time follow the version in force (FR-001 to FR-005). Commit type `fix`.
  - Tests first, seen failing before the change:
    - `src/features/apps/__tests__/apps.service.feature`: import then save of a first version from the app's URL sets
      the fetch time to the save's time; activating a fetched version sets its save time; activating an uploaded or
      built version clears it; activating an older fetched version gives its time.
    - `src/features/apps/__tests__/apps.api.feature`: the same through HTTP for import then save and for activation
      (in-memory and Postgres).
    - `apps.repository.contract.ts` (if activation's new field needs it): both stores write the given fetch time on
      activation.
    - Unchanged and still passing: "Uploading a schema clears the fetch time of a fetched one", "Reloading uses the
      clock", the reload that saves a version that isn't activated (`"schemaFetchedAt": null`), the start-up sync.
  - `src/features/apps/apps.repository.ts`: `ActivationOptions` gets the fetch time to write; the comments of
    `InsertSchemaVersionOptions` and `insertSchemaVersion`.
  - `apps.repository.postgres.ts`, `apps.repository.mock.ts`: `activateSchemaVersion` writes it with the schema.
  - `apps.schema-versions.service.ts`: `activate` works it out from the target version (`import-app-url` → its
    `createdAt`, else null); `saveDefinition` passes a fetched version's `createdAt` for a first version.
    `apps.service.ts` `reloadSchema`: its own `now()` goes if it is now redundant.
  - `apps.types.ts` and `docs/openapi.yaml` (`App.schemaFetchedAt`, `reloadAppSchema`): the new text
    (contracts/changed-answers.md).

## Phase 4: User Story 2 - A library key never ends in "-" (P2)

- [X] T003 [P] [US2] Cut a slug before removing its trailing `-` (FR-006, FR-007). Commit type `fix`.
  - Test first, in `src/features/library/__tests__/library.keys.feature` (and steps): a text whose cut lands after a
    space (quickstart's sentence) gets a 59-character slug without the `-`; its second key ends `-2`, not `--2`; a
    short text is unchanged. Seen failing before the change.
  - `src/features/library/library.keys.ts`: cut, then strip; the function's comment.

**Checkpoint**: piece 2 of 4. Bernhard tries the key in the app (quickstart) and reads `try-it.md`.

## Phase 5: User Story 4 - Both sign-ins answer the same way (P2)

- [X] T004 [P] [US4] Answer Firebase sign-in with 201 and `Location` (FR-010). Commit type `fix`.
  - Test first, in `src/features/session/__tests__/session.firebase.api.feature`: the four successful sign-ins expect
    201 and the tenant outline's row `201`; the first also expects `Location: /api/me`. Seen failing before the change.
  - `src/features/session/session.routes.ts`: `res.status(201).location('/api/me').json(session)`.
  - `docs/openapi.yaml` `POST /api/session`: one 201 answer with `Location`; the description.

## Phase 6: User Story 5 - The ZIP reader's release check runs on any system (P2)

- [X] T005 [P] [US5] Check the reader's release without `/proc` (FR-011). Commit type `test`.
  - `src/shared/zip/__tests__/zip-reader.service.steps.ts`: spies on `fs.open` (the descriptor opened for the ZIP's
    path) and `fs.close`; "the ZIP file should no longer be open" expects that descriptor closed. `isOpenByThisProcess`
    and its `/proc` import go. The feature file's text stays.
  - Red: remove `zipfile.close()` from `src/shared/zip/zip-reader.ts`, see the scenario fail, undo.

## Phase 7: User Story 6 - Every test file's name says its layer (P3)

- [X] T006 [US6] Rename 33 feature files to their layer (FR-012 to FR-014). Commit type `test`.
  - `git mv` each file in the spec's renames table and its steps files (37); in each steps file only the line that
    names the feature file changes.
  - The comments that name a renamed file: `src/features/language-apps/language-apps.live-version.ts`,
    `src/shared/data/__tests__/batch-writes.contract.ts`, `language-references.contract.ts`,
    `reference-guard.contract.ts`.
  - `jest.db.config.ts`: the `'**/health.steps.ts'` entry goes (`*.api.steps.ts` picks up `health.api.steps.ts`).
  - Proof: each run's suite and test counts equal those of the task commit before it; `git show --stat -M` lists
    renames only.

**Checkpoint**: piece 3 of 4. Bernhard signs in on 5712 (mock, as before) and reads the rename list.

## Phase 8: Living documents

- [X] T007 Update `docs/specs/DEVSPEC.md`: 8 (the `languages` row: default `draft`; the apps row if needed), 9.1 (one
  sign-in row for both providers), 14.2 (cut, then strip), 19 (the fetch time follows the version in force), 33
  (`0035`); check the PRD (expected unchanged); version, date, change log.
- [X] T008 Update `docs/specs/TESTSPEC.md`: the renamed files' rows, sections 2 and 36 where they name files, the new
  scenarios, section 1's counts, section 42's pass count of the last gates; version, date, change log. Last, so its
  counts are final.

## Phase 9: Review

- T009 onward: an independent QA agent (started on Bernhard's yes) checks every acceptance scenario and runs the gates;
  each finding becomes its own task and commit.
- [X] T009 [US1] [US3] [US4] The QA review's findings, in one commit (Bernhard, 2026-12-14). Commit type `test`.
  - `test/support/api-steps.ts`: "I have signed in with a Firebase token" expects 201 (T004 left it at 200).
  - `apps.startup.service.feature`: the start-up sync keeps a legacy app's fetch time on its first version; a
    legacy version activated again has none (FR-002, FR-004).
  - `session.api.feature`: mock sign-in's `Location: /api/me` (US4-2); `rollback.db.feature`: the language is
    still a draft after `0035` is applied again (US3-2).
  - `docs/openapi.yaml` `App.schemaFetchedAt`: the legacy cases (FR-005); spec US2-1: "does not end in `-`".
  - Checks: only the touched files (Bernhard: "test only the changes").

## Dependencies & Execution Order

- T001 first (research R8). T002 and T003 after it, in either order (different features).
- T004, T005 and T006 after piece 2; they share no file. T006 last, so its counts compare with T005's run and it
  renames `library.keys.feature` after T003 has changed it.
- T007 → T008, after T001 to T006: T008 counts the final scenarios.
- Bernhard's pieces: T001 to T003 (piece 2); T004 to T006 (piece 3); T007, T008, the QA review and its tasks
  (piece 4).

## Analysis (2026-12-14, before the code)

| Requirement | Task | Scenarios |
|---|---|---|
| FR-001 to FR-005 (fetch time) | T002 | `apps.service.feature`, `apps.api.feature` (new and unchanged) |
| FR-006, FR-007 (slug) | T003 | `library.keys.feature` (→ `.service` in T006) |
| FR-008, FR-009 (status default) | T001 | `languages.defaults.db.feature`, `rollback.db.feature`, `scripts.db.feature` |
| FR-010 (sign-in) | T004 | `session.firebase.api.feature`; `session.api.feature` unchanged |
| FR-011 (ZIP check) | T005 | `zip-reader.service.feature` |
| FR-012 to FR-014 (names) | T006 | both runs' counts |

Findings:

- No requirement without a task; no task without a requirement.
- Three tasks follow Bernhard's answers (Q1 to Q3, 2026-12-14): T001, T002 and T004; Q3's answer differs from the work
  brief's default (research R1).
- MEDIUM: the brief planned `docs/openapi.yaml` in the DEVSPEC task; here it rides with T002 and T004, so each commit's
  code and contract agree.
- LOW: the brief numbered the status default T003; it runs first here, so it is T001.
- LOW: `develop`'s usage-line failure in `scripts.db.feature` (#95) is out of scope unless Bernhard asks.
- No CRITICAL or HIGH finding.
