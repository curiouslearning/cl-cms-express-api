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
