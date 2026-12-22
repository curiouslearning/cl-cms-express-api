# Tasks: AI pre-fill lands as a draft (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #120. Tests are not optional (constitution III): each task
writes its scenarios first and sees them fail, then implements. One commit per task (constitution VIII), fast mode.

## Phase 1: Storage

- [X] T001 [US1] [US2] Drafts in storage: `draft_status`, `reviewed_by`, `reviewed_at` on `app_content_versions`
  (`apps.schema.ts`), migration `0040_content-version-drafts` with its guarded down; repository interface, mock and
  Postgres: live reads ignore drafts, `insertDraftContentVersion` (supersedes the earlier pending draft),
  `insertContent` with a draft first version, `acceptDraft`, `discardDraft`, `draftContentVersions`,
  `deleteContent` with `keepLive`. Scenarios in `apps.repository.feature` (contract, mock and Postgres).

## Phase 2: Rules

- [X] T002 [US1] [US2] [US3] Draft rules in the service: a bearer caller's create, data change and re-resolve store
  pending drafts; language change, live delete and legacy data writes are 403 for a bearer caller; accept and discard;
  views (`drafts`, `draftStatus`, `reviewedBy`, `reviewedAt`, `versioned` counting drafts, `draft` read, the draft
  shown when nothing is live). Scenarios in `apps.drafts.service.feature`. The routes and tools pass the caller, so
  the commit stays green; the existing MCP and API scenarios whose token writes now land as drafts are updated in it.

## Phase 3: Wiring

- [X] T003 [US2] Routes: accept and discard (session, editor), `?draft=true`, the caller passed to the writes;
  `docs/openapi.yaml`. Scenarios in `apps.drafts.api.feature` (happy paths, bearer 403, contributor 403, 404, 409,
  400, a bearer write not served, a bearer delete of a served document 403; the 422 on accept is tested once, in the
  service scenarios).
- [X] T004 [US1] [US3] MCP: the write tools say their write is a draft; `app_contents_get` takes
  `draft`; a path update starts from the pending draft. `apps.write.mcp.feature` (and the other MCP features whose
  writes now land as drafts) updated; `docs/mcp-tools.md`.

- [X] T008 Migration 0040 in the database scenarios (found while writing T007): the rollback and script scenarios
  name the new head, and a new rollback scenario shows a written draft makes 0040's rollback need the flag
  (`rollback.db.feature`, `scripts.db.feature`).
- [X] T009 Fix T004: `app_contents_get` passes `draft` as a boolean (`exactOptionalPropertyTypes` refused the
  optional value; T004's gate output hid the type error).

## Phase 4: Living documents

- [X] T005 DEVSPEC: sections 6.3, 6.3.1, 8.2, 19, 28.5, 33; fragment `docs/specs/changes/120-devspec.md`.
- [X] T006 PRD: new R-56, R-05, R-24, R-25, R-38 and the traceability rows; fragment `120-prd.md`.
- [X] T007 TESTSPEC: the new feature file's row, the changed suites; fragment `120-testspec.md`.

## Phase 5: Rework after review (21 Dec 2026)

The review asked for changes; George decided that drafts get their own table (spec.md, "Rework after review"). One
commit per task, scenarios first and seen failing. T001 to T004 and T008 stated gates that had not all passed (T004's
typecheck, `test:db` between T001 and T008); T009 and this phase fix that.

- [X] T010 [A] Drafts in their own table: `app_content_drafts` (`apps.schema.ts`), migration `0041_content-drafts`
  regenerated in place with its guarded down and its `docs/migrations.md` row; `app_content_versions` back to its
  shape; repository interface, mock and Postgres (`insertDraft`, `findDraft`, `listDrafts`, `acceptDraft`,
  `discardDraft`, drafts deleted with their content) under the shared contract; the service reads and writes drafts
  there; the rollback and script database scenarios name the new head and table; content copy leaves the table behind
  (`copy-plan.ts`, `copy-plan.service.feature`).
- [X] T011 [D] A token's create stores a proposed document (no content row): `insertDraft` for a proposed document,
  `listProposals`, `deleteProposal`, `acceptDraft` creating the row; the service's proposed documents (list with
  `proposed=true`, read with `draft=true`, change, delete, accept, discard, public 409); the draft filters that kept a
  draft-only content "versioned" removed; not counted by activation readiness. OpenAPI, `docs/mcp-tools.md`.
- [X] T012 [B] A token deletes only a proposed document: a document with a content row (a live version, or served as
  `legacy`) is 403; `deleteContent`'s `keepLive` removed with its contract scenario.
- [X] T013 [C] A token never adopts: its data change, re-resolve and rename of an unversioned document or one with a
  previous release's edit adopt nothing (drafts of what it sent, or of the stored document).
- [X] T014 [F] A pending draft does not count for activation readiness or schema version usage (repository contract).
- [X] T015 DEVSPEC for the rework (body and fragment `120-devspec.md`).
- [X] T016 PRD R-56 for the rework (body and fragment `120-prd.md`).
- [X] T017 TESTSPEC for the rework (body and fragment `120-testspec.md`).
- [X] T018 The Postgres proposal check: the raw `not exists` subquery gets its parentheses (found by the branch's one
  `npm run test:db` run: 14 scenarios failed on Postgres only).

## Phase 6: Second review (22 Dec 2026, APPROVE WITH NITS)

One medium and five low findings; one task and commit each, scenarios first.

- [X] T019 [M1] A person's document may take a pending proposed document's name (a proposal never blocks a person);
  accepting the proposal is then refused (`taken`, 409) and changes nothing. Repository contract scenario, mock and
  Postgres (`apps.repository.feature`).
- [X] T020 [L4] Stale text: `spec.md` FR-007 no longer says a draft is shown by default (FR-011: a proposed document
  is read only with `draft=true`); the service's `deleteContent` comment says "a proposed document"; the leftover
  `keepLive` doc comment in `apps.repository.ts` removed.
- [X] T021 [L5] A proposed document never blocks a person: deleting an app with only proposed documents deletes their
  drafts in the same transaction (mock and Postgres), as it deletes its schema versions and activations. Repository
  contract scenario (`apps.repository.feature`).
- [X] T022 [L6] Duplicate scenarios: "its name must be free" and "not counted, not blocking" stay in the repository
  contract; the service's copies go (the scenario "A token's new document takes a name no document and no other
  proposed document has", the two count and readiness lines, and their two step definitions). One test fewer.
- [X] T023 DEVSPEC for the second review: a proposal never blocks a person (its name may be taken, accept is then
  409; its app's delete deletes it), the app delete and `apps_delete`; fragment `120-devspec.md`.
- [X] T024 TESTSPEC for the second review: section 18 (the repository's two new scenarios, the service's duplicates
  gone); fragment `120-testspec.md` (counts left to `npm run specs:stamp`).

## Phase 7: Merge of develop (#119's 0040)

- [X] T025 Renumber the drafts migration to `0041_content-drafts` after develop's `0040_app-schema-proposals` (#119):
  develop's journal and 0040 snapshot kept, `db:generate` gives the same SQL with its snapshot after 0040's; the down is
  renamed with its guard; the rollback and script scenarios name the head 0041 and 42 migrations, both 0040 and 0041
  rollback scenarios kept; `docs/migrations.md`, DEVSPEC section 33, TESTSPEC section 34, the fragments and the spec
  folder follow.
