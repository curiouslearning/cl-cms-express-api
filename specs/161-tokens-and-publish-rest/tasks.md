# Tasks: Tokens can't change app-facing content without a person, the rest of #83 (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #83. Tests are not optional (constitution III): each task
writes its scenarios first and sees them fail, then implements. One commit per task (constitution VIII), fast mode.
For each part the first scenario written shows a token changing what is served today.

## Phase 1: Schema activation is a person's act (decision 3)

- [X] T001 [US4] No MCP tool activates a schema version: `apps_activate_schema_version` removed, `apps_create` takes
  no `definition`, and a token's save of an app's first version (`baseRevision` null) is 403 in the schema versions
  service. Scenarios: the admin tools' MCP feature (first: an admin's token activates a version today) and the
  schema versions service feature; the tool counts and `docs/mcp-tools.md` follow.
- [X] T002 [US4] `POST /api/apps/:id/schema/versions/:revision/activate` and `POST /api/apps/:id/schema/reload` are
  session-only (before the role); `docs/openapi.yaml` `cookieAuth` only. API scenarios (a bearer is refused with the
  session message).

## Phase 2: Library media drafts (decision 2)

- [X] T003 [US1] [US2] Storage: `library_media_drafts` (`library.schema.ts`), migration `0042_library-media-drafts`
  with its guarded down and its `docs/migrations.md` row; the rollback and script database scenarios name the new
  head; content copy leaves the table behind; repository interface, mock and Postgres under one contract
  (`library.media-drafts.repository.feature`).
- [X] T004 [US1] [US2] [US3] Rules: the media drafts service (propose, supersede, accept in one unit with the
  registry, discard, file, pending, forget), the phonics targets on the batch writes (new `updateGraphemeSounds`, in
  the upsert architecture check's batch list; exercised on Postgres by the T005 API scenarios) and the text asset
  targets. Scenarios in `library.media-drafts.service.feature`.
- [X] T005 [US1] [US2] [US3] REST: a bearer's PUT of a picture or recording is a draft (202); a bearer's remove of a
  served file and delete of an asset or sound with one are 403; drafts go with their asset; accept, discard and the
  draft's file under `/api/library/media-drafts`; `mediaDrafts` in the asset detail; `docs/openapi.yaml`. Scenarios
  in `library.media-drafts.api.feature` (first: a bearer's new word recording is served at once today).
- [X] T006 [US1] [US3] MCP: the set tools write drafts and say so, the remove and delete tools never remove a served
  file, `library_get_asset` lists `mediaDrafts`; the MCP features whose token writes were live are updated;
  `docs/mcp-tools.md`.

## Phase 3: Uploads need an editor role (decision 1)

- [X] T007 [US5] `POST /api/content-items` needs `admin` or `user` (session or token), refused before the body is
  read; `docs/openapi.yaml` `x-roles`. Scenario first: a contributor's `upload` token uploads today.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [X] T008 DEVSPEC: 6.3, 6.3.1, 6.4, 8.2, 13, 14, 16.1, 19, 28.5, 33; fragment `83-devspec.md`.
- [X] T009 PRD: R-04, R-05, R-15, R-18, R-22, R-23, R-38, R-56, new R-58, the roles table and the traceability rows;
  fragment `83-prd.md`.
- [X] T010 TESTSPEC: the new feature files' rows and the changed suites; fragment `83-testspec.md`.
- [X] T011 Fix found by the branch's `npm run test:db`: `rollback.db.feature`'s failing-migration scenario counts the 43 migrations (0042 added one).

## Phase 5: Review of the branch (CHANGES REQUESTED) and the restated upload decision

- [X] T012 (A) Decision 1 restated: only a contributor's session is refused the upload; every token uploads as before
  (an `upload` token whoever owns it, with a contributor's upload rules again); OpenAPI, `docs/mcp-tools.md`, PRD
  (roles, R-04, R-05, R-18), DEVSPEC (6.3.1, 6.4, 16.1), TESTSPEC and `spec.md` follow.
- [X] T013 (B) Scenarios: a token gets 403 removing a word's, syllable's or sentence's served recording and deleting
  the asset while it has one; the `library_remove_audio` scenario's title says what it does.
- [X] T014 (C) `GET /api/library/media-drafts/:draftId/file` serves any signed-in caller (FR-006), as the asset detail
  lists drafts to every role; accept and discard stay an editor's session; OpenAPI `x-roles`, DEVSPEC 14.
- [X] T015 (D) `spec.md` FR-004 corrected to the code: propose already checks the file as a person's upload is
  checked, so accept checks only that the asset and the file are still there (404 gone asset, 409 gone file).
- [X] T016 (F) Leftovers: propose removes its file when the draft's row cannot be written, and forgets a draft whose
  asset (or sound) a person deleted meanwhile (404); the accept-against-upload race is noted in DEVSPEC 14.
- [X] T017 (browser check) Every library list item carries `pendingMediaDrafts`, counted in one grouped read per list
  (`countPending`, mock and Postgres under the contract), and the list takes `mediaDrafts=pending|none` like `audio`;
  `library_list_assets` follows; OpenAPI, `docs/mcp-tools.md`, PRD R-58, DEVSPEC 14, TESTSPEC.
- [X] T018 (merge of `develop`, #118) The audit entry of a media draft's accept or discard names the asset as well as
  the draft (`addStoredRecords`), so the asset's history shows who accepted or discarded its file; a refused discard
  adds none. Scenarios in `library.media-drafts.api.feature`; DEVSPEC 14, TESTSPEC.
- [X] T019 Fix found by the merge's `npm run test:db`: `rollback.db.feature`'s failing-down scenario counts 46
  tracking rows (44 migrations and its two probes), not develop's 45.
