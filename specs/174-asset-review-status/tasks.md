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
- [X] T004 [US2] Each recording version carries `review` (`library.audio-versions.service.ts`, `docs/openapi.yaml`); a new
  version is `notReviewed`

## Phase 3: User Story 3 - Find what still needs a review (P2)

**Goal**: the list and the detail carry the state; the list filters by it. **Independent test**: list words by each state.

- [X] T005 [US3] `review` on list items and the detail, with `changedSince`, and the `review` filter
  (`library.read.service.ts`, `library.types.ts`, `library.validation.ts`, `mcp/library.tool-schemas.ts`,
  `docs/openapi.yaml`)

## Phase 4: User Story 4 - An AI client checks and comments (P2)

**Goal**: an MCP client reads reviews, sets AI checked and comments. **Independent test**: every state with an `edit` token.

- [X] T006 [US4] `library_list_reviews` and `library_add_review` (`mcp/library.review-tools.ts`), `docs/mcp-tools.md`
  (`__tests__/library.reviews.mcp.feature`)

## Phase 5: Living documents (body and fragment in `docs/specs/changes/`)

- [X] T007 `docs/specs/DEVSPEC.md`: sections 6.3.1, 8.2, 14, 28.5, 33, 33.1; fragment `40-devspec.md`
- [X] T008 `docs/specs/PRD.md`: R-61 and its traceability row, R-13 and R-60's mention of #40; fragment `40-prd.md`
- [X] T009 `docs/specs/TESTSPEC.md`: the new feature files' rows; fragment `40-testspec.md`

## Phase 6: Review of the branch (each its own scenario first)

- [X] T010 [US1] A content marker of the reviews' own, for "changed since its review" (george, 29 December 2026: "content
  only", D8): text, gloss, picture, a letter's sounds, a word's segments and the derived pronunciation; tags and notes do
  not count (`library.reviews.marker.ts`)
- [X] T011 [US1] The marker on the asset detail, each recording version and `library_list_reviews`; accepted by both POST
  routes and `library_add_review`; 409 `REVIEW_CONTENT_CHANGED` when the content is another one
- [X] T012 [US3] Requirement checks and Publish's asset set read no reviews (`open()` of `library.read.service.ts`)
- [X] T013 [US3] The detail and the recordings read the current states of one asset, not a language's or a whole history
- [X] T014 [US3] The states of a language are read with the columns a list needs
- [X] T015 [US1] A deleted asset is refused inside the write's transaction
- [X] T016 [US1] An entry's time is taken inside the write's lock, so times follow the order
- [X] T017 [US1] The history is paged, on REST and MCP
- [X] T018 [US4] What the tools answer for a deleted asset is documented
- [X] T019 [US3] `review=changed` lists what changed since its review
- [X] T020 The missing scenarios: a token over Native reviewed on REST and MCP, 20 races on a recording, the history of a
  deleted asset
- [X] T021 `docs/migrations.md`: reviews left without a recording or an asset after a rollback
- [X] T022 `spec.md`: the exception that lets two folders use 040 (withdrawn by T024)
- [X] T023 TESTSPEC counts and the fragments
- [X] T024 The folder is `specs/174-asset-review-status`, the next free number; references follow
- [X] T025 The full gates after the review, in the TESTSPEC fragment

## Phase 7: The second review of the branch

- [X] T026 [US1] A recording's entry keeps the marker that was checked, and its state says when the asset's content changed since
- [X] T027 [US1] One letter, phoneme or word is read without its whole language, so a marker is cheap
- [X] T028 [US1] An asset deleted while its marker is read answers 404, not 500
- [X] T029 [US4] The tools say where the marker to send comes from
- [X] T030 The review page's lists read no review states (`src/app.ts`)
- [ ] T031 DEVSPEC 14.2: a phoneme's label edit marks the phoneme only while it has an IPA
- [ ] T032 TESTSPEC counts and the fragments
- [ ] T033 The full gates, in the TESTSPEC fragment

## Dependencies

T001 → T002 → T003 → T004 → T005 → T006 → T007 to T009. MVP: T001 to T003. T011 needs T010; the web part needs
T011 and T017.
