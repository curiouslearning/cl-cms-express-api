# Tasks: Review assignments and checklists

**Input**: [spec.md](spec.md), [plan.md](plan.md), [data-model.md](data-model.md),
[contracts/review-assignments.md](contracts/review-assignments.md). Issue #62.

George accepted the recommended answers to Q1, Q2, Q3, Q5 and Q9 to Q12 on 30 Dec 2026, so slice 1 can start. Q8 (UI
text) stays open: slice 1 leaves UI text out, as recommended.

Each task writes its scenarios first, sees them fail, then implements. One task, one commit (constitution VIII), fast
mode; T001 and T002 also run their Postgres suites. No task is `[P]`: each needs the one before it.

## Slice 1, API (cl-cms-express-api)

### Phase 1: Foundation

- [X] T001 `ReviewsService.add` becomes `prepare` (every read and check, before any unit) and `store` (the insert only);
  `store` and `ReviewsRepository.add` take an optional unit of work and then use nothing but its transaction
  (`src/features/library/library.reviews.*`), so another write can commit with a review. Scenarios: a unit that fails
  leaves no entry (`library.reviews.repository.feature`); more units at once than the pool has connections all finish (a
  Postgres-only `library.reviews.unit.db.feature`). `add` stays for today's callers, unchanged
- [X] T002 The two tables (`src/features/review-assignments/review-assignments.schema.ts`), migration
  `drizzle/0049_review-assignments.sql` with its guarded down and `docs/migrations.md` row; the repository, mock and
  Postgres under one contract (`review-assignments.repository.feature`: create with checks under the language's lock,
  `no-language` when it is gone, list with counts, filters and order, answer in a unit, refuse under the row's lock when
  cancelled or reassigned meanwhile); `src/shared/data/repositories.ts` (deleted with the language),
  `src/shared/db/{schema,copy/copy-plan}.ts` (left behind), `docs/content-copy.md`; the rollback and script scenarios
  name the new head

### Phase 2: User Stories 1 to 4 - assign, answer, list, correct (P1, P2)

**Independent test**: `npx jest src/features/review-assignments`.

- [X] T003 [US1] [US4] Creating and changing (`review-assignments.service.ts`, `.types.ts`, `.validation.ts`): the
  selection, the checklist's checks, what is left out, the made title, who can be assigned, the due date, cancelling
  (`review-assignments.service.feature`)
- [X] T004 [US3] Reading: progress, state from an injected clock, names for editors only, a deleted asset, a reviewer who
  can no longer review
- [X] T005 [US2] Answering: the three verdicts, the comment rule, the reviewer only, the marker and the recording version,
  the review prepared before the unit opens, its insert and the answer in one unit, answering again,
  no Skip after Yes or Problem (refused under the row's lock too)
- [X] T006 [US1] [US3] [US4] `GET /`, `GET /reviewers` (session only), `POST /`, `GET /{id}`, `PATCH /{id}` (session only):
  `review-assignments.routes.ts`, `index.ts`, the mount in `src/app.ts`, `docs/openapi.yaml`, the audit log's kind
  `review-assignment` (`audit-log.record-types.ts`); `review-assignments.api.feature`
- [X] T007 [US2] `GET /{id}/items/{assetId}` and `PUT /{id}/checks/{checkId}/answer` (session only), `docs/openapi.yaml`;
  the answer's audit entry also names the asset and the recording version (`addStoredRecords`), as #40's routes do;
  API scenarios: an answer shows as the asset's and the recording's state in the library, and its entry is found by the
  asset's id and by the version's

### Phase 3: User Story 5 - MCP (P2)

- [X] T008 [US5] `review_assignments_create`, `_list`, `_get` (`mcp/`), registered in `src/app.ts`, `docs/mcp-tools.md`;
  creating names the reviewer by email; `review-assignments.mcp.feature`

### Phase 4: Living documents (body and fragment in `docs/specs/changes/`)

- [X] T009 `docs/specs/DEVSPEC.md`: sections 6.2, 6.3.1, 8.2, 28.5, 33, 35, 40.1 and a new section for the feature;
  fragment `62-devspec.md`
- [X] T010 `docs/specs/PRD.md`: new R-65 and its traceability row, "partly built" with slices 2 to 4; fragment `62-prd.md`
- [X] T011 `docs/specs/TESTSPEC.md`: the new feature files' rows; fragment `62-testspec.md`

**Checkpoint**: independent review, then the pull request into `develop`. Usable through MCP and REST without the web,
except that answers need a signed-in session.

## Slice 1, web (cl-cms-react-app)

Done in that repo's own `specs/062-review-assignments/tasks.md`, on its branch `62-review-assignments`, numbered from T001
there: T012 is its T001 and T002, T013 its T003, T014 its T004, T015 its T005, T016 part of its T001, T002 and T004, T017 to T020
its T006 to T009, T021 its T010. It is released after the API part.

- [X] T012 [US3] The client and its mock (`src/shared/api/http/reviewAssignments.ts`, `mock/reviewAssignments.ts`), and the
  list page S42 at `/review-assignments`: the "Assigned to me" and state filters in the address, progress in words,
  Overdue not by colour alone; the route and the menu item; specs first
- [X] T013 [US1] The "New assignment" form on S42 (editors): language, kind, state, range with its count, checklist,
  reviewer, due date; what the API refuses is said at the field
- [X] T014 [US2] The checklist page S43 at `/review-assignments/:id`: the item list, the current item with its recordings,
  Yes, Problem, Skip, the required comment, "Save and next"; on 409 it loads the item again and keeps the comment; read
  only for everyone but the reviewer
- [X] T015 [US4] Change and cancel on S43 (editors), with a confirmation for cancelling
- [X] T016 The audit log page names the new kind of record; both addresses join the accessibility sweep
  (`src/test/a11y.tsx`)
- [X] T017 `docs/specs/UISPEC.md`: S42, S43, sections 3.2, 7.1, 9.1, 9.2; fragment `62-uispec.md`
- [X] T018 `docs/specs/PRD.md`: the web row of R-65; fragment `62-prd.md`
- [X] T019 `docs/specs/DEVSPEC.md`: the feature and its client; fragment `62-devspec.md`
- [X] T020 `docs/specs/TESTSPEC.md`; fragment `62-testspec.md`
- [X] T021 `CHANGELOG.md` and `specs/062-review-assignments/test-plan.md`

**Checkpoint**: slice 1 done. The issue stays open.

## Slice 1, first independent review (cl-cms-express-api)

Tests first and seen red, one commit each. M and L are the review's own numbers.

- [X] T022 M1: a Skip that names a recording the check does not serve is refused (409), so its id is not stored or audited
- [X] T023 M2: scenarios for what a range selects: the list's order from a place after the first, the `review` filter, and
  words with and without a recording
- [X] T024 L1: an answer that is sent again unchanged adds no second entry to the history
- [X] T025 L2: who sees no names can only filter `reviewer=me` (403); `docs/openapi.yaml`
- [X] T026 L3: `answeredBy` on a check, for editors only; `docs/openapi.yaml`
- [X] T027 L5: the 409 says whether the asset was deleted or its recording is another one
- [X] T028 L6: the lock scenario holds the repository's own insert open
- [X] T029 L4: `spec.md` records the small window against FR-007
- [X] T030 L7: a stray ",;" in the TESTSPEC fragment; `spec.md` on R-65
- [X] T031 `spec.md`: "For George, not decided in slice 1"
- [X] T032 `docs/specs/DEVSPEC.md`, `docs/specs/TESTSPEC.md` and `docs/mcp-tools.md` follow T022 to T028; their fragments

## Slice 1, second independent review (cl-cms-express-api)

- [X] T033 Low 1: the same answer from another reviewer, after the assignment was given to them, is stored as theirs
- [ ] T034 `develop` merged, what ran on the merged tree, and the documents of T033

## Later slices: outline only, not to be started

Written out as real tasks when George has answered; the counts are estimates.

- **Slice 2, games** (Q6, Q7; one migration; about 8 API and 5 web tasks, and documents): `game_reviews` and its states;
  game assignments with items by number; the reviewer's play link through previews; the state on a content version; the
  `kind` filter; MCP.
- **Slice 3, re-record** (Q4; no migration; about 3 API tasks and 1 web task, and documents): the library's `toRecord()`
  with a reason; the worklist, its tool and page.
- **Slice 4, outside reviewers** (after cutover; no migration expected; about 4 API and 3 web tasks, and documents): their
  routes under `/api/review`, their reads narrowed to assigned items, the checklist in S39; its own security review.

## Dependencies

#65's `0048_groups` in `develop`, then T001 to T021 in order. The smallest useful API part is T001 to T007. Slices 2, 3
and 4 each need slice 1 and not each other.
