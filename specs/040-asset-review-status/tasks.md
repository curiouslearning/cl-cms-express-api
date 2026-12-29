# Tasks: Asset-level review status (API part)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #40.

Each task writes its scenarios first, sees them fail, then implements. One task, one commit (constitution VIII), fast mode;
the migration also runs its Postgres suites. Nothing here is `[P]`: the tasks touch the same feature folder.

## Phase 1: Foundation (blocks every story)

- [X] T001 `library_reviews` (`src/features/library/library.schema.ts`), migration `drizzle/0046_asset-reviews.sql` with its
  guarded down and `docs/migrations.md` row; `library.reviews.repository.ts` with its mock and Postgres implementations
  under one contract (`__tests__/library.reviews.repository.feature`); registered in `src/shared/data/repositories.ts`,
  deleted with its language, moved by the content copy (`src/shared/db/copy/copy-plan.ts`, `docs/content-copy.md`); the
  rollback and script scenarios name the new head
- [X] T002 The rules (`src/features/library/library.reviews.service.ts`): one of state and comment, a comment for
  `problemFound`, UI text refused, a deleted asset 404, a token's states, the author for editors only
  (`__tests__/library.reviews.service.feature`)

## Phase 2: User Stories 1 and 2 - Record a review of an asset and of a recording (P1)

**Goal**: an editor sets states and comments; staff read the history. **Independent test**: two states on a word and one on
its recording, read back.

- [X] T003 [US1] `POST` and `GET /api/library/assets/{id}/reviews` and `POST /api/library/audio-versions/{versionId}/reviews`
  (`library.routes.ts`, `library.validation.ts`, comment "at most 500 characters"), `docs/openapi.yaml`, the audit entry
  that names the asset (`__tests__/library.reviews.api.feature`)
- [ ] T004 [US2] Each recording version carries `review` (`library.audio-versions.service.ts`, `docs/openapi.yaml`); a new
  version is `notReviewed`

## Phase 3: User Story 3 - Find what still needs a review (P2)

**Goal**: the list and the detail carry the state; the list filters by it. **Independent test**: list words by each state.

- [ ] T005 [US3] `review` on list items and the detail, with `changedSince`, and the `review` filter
  (`library.read.service.ts`, `library.types.ts`, `library.validation.ts`, `mcp/library.tool-schemas.ts`,
  `docs/openapi.yaml`)

## Phase 4: User Story 4 - An AI client checks and comments (P2)

**Goal**: an MCP client reads reviews, sets AI checked and comments. **Independent test**: every state with an `edit` token.

- [ ] T006 [US4] `library_list_reviews` and `library_add_review` (`mcp/library.review-tools.ts`), `docs/mcp-tools.md`
  (`__tests__/library.reviews.mcp.feature`)

## Phase 5: Living documents (body and fragment in `docs/specs/changes/`)

- [ ] T007 `docs/specs/DEVSPEC.md`: sections 6.3.1, 8.2, 14, 28.5, 33, 33.1; fragment `40-devspec.md`
- [ ] T008 `docs/specs/PRD.md`: R-61 and its traceability row, R-13 and R-60's mention of #40; fragment `40-prd.md`
- [ ] T009 `docs/specs/TESTSPEC.md`: the new feature files' rows; fragment `40-testspec.md`

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 to T009. MVP: T001 to T003.
