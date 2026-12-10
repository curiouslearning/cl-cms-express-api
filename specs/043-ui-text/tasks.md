---

description: "Tasks for UI text in the language library (Git Issue #43)"
---

# Tasks: UI text in the language library (Git Issue #43)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/ui-text-api.md](contracts/ui-text-api.md)

**Prerequisites**: plan.md, spec.md

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

**Gates**: full gates at every task commit (no fast mode): `npm run typecheck`, `npm run lint`,
`npm run test:coverage` and `npm run test:db`, each on the task's own tree, `test:db` on a throwaway Postgres 16.

**Written after the code**: the code was built and tried with Bernhard before this list (plan.md, Complexity
Tracking). Each task is committed from that code; red is shown by running the task's new scenarios on the tree of the
task before it, where they fail.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US6)
- Include exact file paths in descriptions

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- typecheck, lint, test:coverage and test:db MUST pass at every task commit; `git revert <sha>` undoes exactly one task.
- Subject: `<type>(ui-text): <TaskID> <imperative summary>`; body line: `Spec: specs/043-ui-text/tasks.md#<TaskID>`
  and `Part of curiouslearning/cl-cms-express-api#43`.
- Spec artifacts are committed as `docs(ui-text): ...` before the first task commit. No squashing or rewriting task
  commits before review.

## Living documents (constitution, "Living Specs (SDAD) and Spec Kit")

- `PRD.md` (T005), `DEVSPEC.md` (T006), `TESTSPEC.md` (T007): one task and one commit each.
- `UISPEC.md` is unchanged: the API serves no page for UI text (the web app's UISPEC has it).
- Docs-only commits do not re-run the gates: no test or lint reads the spec folder or `docs/specs/` (Bernhard's yes,
  2026-12-10). `docs/openapi.yaml` and `docs/mcp-tools.md` are read by tests, so they go in the code tasks.

## Phase 1: Setup

**Purpose**: keep UI text out of game files before it exists.

- [X] T001 [P] Name the game asset types: `GAME_ASSET_TYPES`, `GameAssetType` and `isGameAssetType` in
  `src/shared/data/asset-registry.ts` (`ASSET_TYPES` still the same five). The published language file
  (`src/features/v2-format/v2-format.types.ts`), the language asset set (`src/features/language-assets/`), requirement
  rules and their MCP schemas (`src/features/requirements/requirements.types.ts`, `requirements.validation.ts`,
  `mcp/requirements.tool-schemas.ts`) and `src/shared/db/register-library.ts` use the game types. Their steps
  (`language-assets.service.steps.ts`, `requirements.check.steps.ts`, `requirements.lists.steps.ts`) follow. No
  behaviour change: the existing scenarios pass unchanged. Commit type `refactor`.

## Phase 2: Foundational (blocking)

**Purpose**: the store every story uses.

- [X] T002 Store UI text in its own table and the registry (FR-006, FR-007, FR-013, FR-029, FR-030, FR-033, FR-034):
  - Migration `drizzle/0033_ui_texts.sql`, `drizzle/down/0033_ui_texts.sql` (guarded), `drizzle/meta/`;
    `uiTextsTable` in `src/features/library/library.schema.ts`, re-exported in `src/shared/db/schema.ts`.
  - `ASSET_TYPES` gains `ui_text`; `RegistryEntry.keyText` and `RegistryFacts.keyText` build the key from the app key
    (`library.facts.ts` `uiTextFacts`, `src/shared/data/fingerprint.ts` `uiTextContentFingerprint`, the Postgres and
    mock registry writers in `library.registry.ts`).
  - `UiTextRecord` and `UiTextRepository` (`library.repository.ts`): the text asset repository unique by app key and
    ordered by position, plus `withKey`; Postgres (`library.textassets.postgres.ts` `order` option) and mock
    (`library.textassets.mock.ts` `slotOf`, `order`, `rowsWhere`).
  - Reads: `library.sources.ts` (UI text items), `library.source.ts` and `library.types.ts` (detail `ui_text`),
    `library.read.service.ts` (`missingAudio` 0 for UI text); snapshots count it.
  - `library.media.ts` `ui-texts` prefix (db:reset); the language delete guard (`countLibraryRows`,
    `countForLanguage`, `src/shared/data/repositories.ts`); the per-type counts in `mcp/library.tool-schemas.ts`;
    language assets keep game types only (`isGameAssetType`).
  - Tests: new `src/features/library/__tests__/library.uitexts.repository.feature` with mock and Postgres steps
    (`library.uitexts.repository.steps.ts`, `library.uitexts.repository.db.steps.ts`): a registered key from the app
    key, a key taken per language while texts repeat, an unknown language, the English order, `withKey`, an update
    that keeps the key, a delete that returns the audio key, a failing registry that leaves nothing, the rows the
    language delete guard counts. Updated:
    `library.read.api.feature`, `library.snapshots.api.feature` (`ui_text` counts), `rollback.db.feature` (the
    rollback of 0033 needs the flag), `scripts.db.feature` (head `0033_ui_texts`).

## Phase 3: User Stories 1 to 5 - the UI text routes (P1, P2)

**Goal**: import, translate, approve, audit and export through `/api/ui-texts`.

**Independent Test**: the two REST features, on the mocks and on Postgres.

- [X] T003 [US1] [US2] [US3] [US4] [US5] Add the UI text routes (FR-001 to FR-005, FR-008 to FR-012, FR-014 to
  FR-024, FR-032):
  - `src/features/library/library.uitexts.service.ts` (import plan and import, create, update, delete, approve,
    audit, export; `translationState`, `placeholderProblem`), `library.uitexts.routes.ts` (import preview, import,
    approval with `requireSession()`, audit, export), `library.textassets.routes.ts` (`before`),
    `library.validation.ts` (`createUiTextSchema`, `updateUiTextSchema`, `importUiTextsSchema`), `library.types.ts`
    (`UiText`, `UiTextState`, `UiTextAudit`, `UiTextExport`, `UiTextImport`), `index.ts` (service, media, router),
    `src/app.ts` (deps and the `/api/ui-texts` mount), `docs/openapi.yaml` (14 operations).
  - Tests: `library.uitexts.api.feature` (18 scenarios) and `library.uitexts.review.api.feature` (9) with their
    steps; new `library.uitexts.service.feature` with fakes (states, placeholders, the import plan's positions,
    approval keeping the update time, the export's order with keys that look like numbers, the audit's languages);
    `test/support/api-steps.ts` (a downloaded body, byte for byte); `library.module.service.steps.ts` (new deps).

**Checkpoint**: an editor can do everything on the UI text page.

## Phase 4: User Story 6 - Claude drafts through MCP (P3)

**Goal**: Claude reads what a language needs and writes drafts; no tool approves.

**Independent Test**: `library.uitexts.mcp.feature`.

- [X] T004 [US6] Let Claude draft UI text through MCP (FR-025 to FR-028):
  - `src/features/library/mcp/asset-types/ui-text.ts` (adapter: create, update, delete, audio, bulk check and
    write), `mcp/asset-types/upsert.ts`, `library.upsert.ts`, `library.upsert-tools.ts`, `library.upsert.workflow.ts`
    (the check hook, keys from `keyText`), `library.tools.ts` (`library_list_ui_text_to_translate`),
    `library.tool-schemas.ts`, `library.tool-support.ts`, `library.write-tools.ts` (tool texts);
    `library.uitexts.service.ts` `toTranslate` and the comma-list note; `library.types.ts` (`UiTextsToTranslate`);
    `src/app.ts` (the bulk write's `uiTexts`); `docs/mcp-tools.md`.
  - Tests: `library.uitexts.mcp.feature` (6 scenarios) with `library.uitexts.mcp.api.steps.ts`; the MCP contract
    test checks the new tool against `docs/mcp-tools.md`.

**Checkpoint**: the 2026-12-10 French run (138 drafts in one dry run and one apply) passes as scenarios.

## Phase 5: Living documents

- [X] T005 Update `docs/specs/PRD.md`: new R-47 (UI text strings and translations), R-48 (review and audit), R-49 (the
  app's file); R-05 (approving UI text is session-only), R-09 (UI text blocks a language delete), R-13 and R-14 (UI
  text in the summary and snapshots), R-15 (`ui_text` in the bulk write), R-38 (54 tools; none approves); summary,
  surfaces, non-goals, risks, traceability rows; v0.2, date, change log.
- [X] T006 Update `docs/specs/DEVSPEC.md`: the mount table, the tables (`ui_texts`), object keys
  (`ui-texts/<id>/audio.<ext>`), the language delete guard, a UI text section in the library chapter (routes, rules,
  states, import, audit, export), the MCP tool table (54: 24 read), migrations (34, to `0033_ui_texts`); v0.2, date,
  change log.
- [X] T007 Update `docs/specs/TESTSPEC.md`: the language library's file table (the four UI text features and their
  scenario counts), the MCP contract (54), the database features (`rollback.db.feature`, `scripts.db.feature`), the
  requirement coverage rows R-47 to R-49 and the changed ones, the pass count from the gates of T004; v0.3, date,
  change log.

## Phase 6: Review

- An independent QA agent reviews the branch against this spec. Its findings are recorded here and become new tasks
  (T008 onward), each its own commit.
- Findings (2026-12-10, QA-1 to QA-14; QA-13 and QA-14 are the web app's). Fixed in T008: QA-1 (Medium) a
  translation's list came back in app-key order, not the English order (FR-014); QA-2 (Medium) User Story 6, scenario
  3 said the bulk apply writes the rest, but like every type's bulk write it is refused while the plan has a conflict
  (the spec was wrong, and its test applied another list); QA-3 the reset scenario held no UI text recording (FR-034);
  QA-4 no requirement rule for `ui_text` was tried (FR-031); QA-6 approving as is was tested only with an English that
  lost a placeholder (User Story 3, scenario 4); QA-7 no draft language in the audit (User Story 4); QA-10 keys that
  look like whole numbers lose the file's order (now stated in FR-004); QA-11 the key rule left out the 60-character
  cut; QA-12 a schema comment said the approver's id. Left as they are, with the reasons in the pull request: QA-5
  (after a bulk write, an approval can move the registry row's time by a few milliseconds), QA-8 (a file over 100 kB is
  413, not 400), QA-9 (two edge cases without a test).

- [X] T008 Fix QA-1 to QA-4, QA-6, QA-7 and QA-10 to QA-12: a translation's list in the English order
  (`library.uitexts.service.ts`); User Story 6 scenario 3, FR-004 and FR-007 corrected; the scenarios for them
  (`library.uitexts.api`, `.review.api`, `.service`, `.mcp`, `scripts.db`, `requirements.lists`); the key rule in
  `docs/mcp-tools.md`; the TESTSPEC counts.

## Dependencies & Execution Order

- T001 → T002 → T003 → T004 → T005, T006, T007 (in that order: each living document cites the code).
- The gates of T001 to T004 run at the same time, each on its own tree and Postgres (Bernhard's yes, 2026-12-10),
  before any of them is committed; a flaky result is re-run alone.

## Analysis (2026-12-10, after the code, before the commits)

| Requirement | Task | Scenarios |
|---|---|---|
| FR-001 to FR-005 (import) | T003 | `library.uitexts.api.feature`, `library.uitexts.service.feature` |
| FR-006, FR-007 (key, registry) | T002, T003 | `library.uitexts.repository.feature`, `library.uitexts.api.feature` |
| FR-008 to FR-012, FR-014 (strings, translations) | T003 | `library.uitexts.api.feature`, `library.uitexts.service.feature` |
| FR-013 (recordings) | T002, T003 | `library.uitexts.api.feature`, `library.uitexts.mcp.feature` |
| FR-015 to FR-020 (review) | T003 | `library.uitexts.review.api.feature`, `library.uitexts.service.feature` |
| FR-021 (audit) | T003 | `library.uitexts.review.api.feature` |
| FR-022 to FR-024 (export) | T003 | `library.uitexts.review.api.feature` |
| FR-025 to FR-028 (MCP) | T004 | `library.uitexts.mcp.feature`, the MCP contract |
| FR-029 (library reads, snapshots) | T002 | `library.read.api.feature`, `library.snapshots.api.feature`; with UI text in them, `library.uitexts.api.feature` (T003) |
| FR-030 (language delete) | T002 | `library.uitexts.repository.feature`; through the API in `library.uitexts.api.feature` (T003) |
| FR-031 (game types only) | T001 | the existing v2 drift, language-assets and requirements scenarios |
| FR-032 (access) | T003 | `library.uitexts.api.feature`, `library.uitexts.review.api.feature` |
| FR-033, FR-034 (migration, reset) | T002 | `rollback.db.feature`, `scripts.db.feature` |

No requirement without a task; no task without a requirement.
