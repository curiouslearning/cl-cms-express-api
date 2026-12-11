# Tasks: Tokens can't change app-facing content without Publish

**Input**: Design documents from `specs/083-token-session-only/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/session-only-writes.md, quickstart.md

**Tests**: required (Principle III). Each task writes or rewrites its scenarios first, sees them fail, then adds the
guard; the scenarios, the code, the OpenAPI change and the `[X]` land in one commit.

**Gates**: fast mode (the user's instruction): typecheck, lint and the touched tests per commit, with a
`Gates (fast mode): …` body line; full `typecheck`, `lint`, `test:coverage` at the end of the branch.

## Phase 1: Setup

None: no new files, dependencies or tables.

## Phase 2: Foundational

None: `requireSession()` exists (`src/shared/auth/auth.ts`).

## Phase 3: User Story 1 — A token cannot delete or clean up versions (P1)

**Goal**: FR-002, FR-003, FR-005, FR-006. **Independent test**: an edit token's DELETE of a version and of superseded
versions answers 403 and nothing is deleted; a session still deletes.

- [X] T001 [US1] Make `DELETE /api/content-items/:id` session-only (session guard before `editorOnly`) in
  `src/features/content-items/content-items.routes.ts`; scenarios in
  `src/features/content-items/__tests__/content-items.delete.api.feature` (an edit token, with and without
  `force=true`, and an upload token get 403 "requires a signed-in session"; the version is still there; an unknown id
  with a token is 403, not 404; a session still deletes); `docs/openapi.yaml` operation `security: [cookieAuth]` and a
  "Session only (spec 083)" note.
- [X] T002 [US1] Make `DELETE /api/content-items/superseded` session-only in
  `src/features/content-items/content-items.routes.ts`; scenarios in
  `src/features/content-items/__tests__/content-items.cleanup.api.feature` (edit and upload tokens get 403; the
  superseded list is unchanged; a session still removes); `docs/openapi.yaml` `security: [cookieAuth]`.

## Phase 4: User Story 2 — A token cannot request a rebuild (P2)

- [X] T003 [US2] Make `POST /api/publishing/rebuild-requests` session-only in
  `src/features/publishing/publishing.routes.ts`; rewrite "An edit token cannot request a publish" in
  `src/features/publishing/__tests__/publishing.api.feature` so the rebuild request is refused with the session
  message and `rebuild.requestId` is unchanged; add an upload-token case; `docs/openapi.yaml` `security: [cookieAuth]`.

## Phase 5: User Story 3 — A token cannot create a preview (P2)

- [ ] T004 [US3] Make `POST /api/content-items/:id/previews` session-only (any role) in
  `src/features/content-items/content-items.routes.ts`; scenarios in
  `src/features/content-items/__tests__/content-items.api.feature` (edit and upload tokens get 403 with the session
  message; a contributor session still gets 201); `docs/openapi.yaml` `security: [cookieAuth]`.

## Phase 6: Living documents

- [ ] T005 Update `docs/specs/PRD.md`: R-05 lists the four writes; R-19, R-20, R-37 say "with a session"; status,
  date, change log.
- [ ] T006 Update `docs/specs/DEVSPEC.md`: section 6.3 (routes that add `requireSession()`), the token-reachable write
  inventory and the open decision, 16.1 (Session-only column), 17 (create needs a session), 26 (rebuild requests);
  status, date, change log.
- [ ] T007 Update `docs/specs/TESTSPEC.md`: scenario counts of the touched feature files and the R-05 coverage row;
  status, date, change log.

`docs/specs/UISPEC.md` is unchanged: the web app already calls these routes with its session.

## Dependencies & Execution Order

T001 → T002 (same route file) → T004 (same route file). T003 is independent. T005–T007 after T001–T004.

## Parallel Example

T003 can be done alongside T001 (different files), but lands as its own commit.

## Implementation Strategy

MVP is US1 (T001, T002). Each task is green on its own and revertable.
