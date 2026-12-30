# Tasks: Play a game with the language's library as it is now

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #57. Scenarios first, seen failing. One commit per task, fast
mode, in order.

- [X] T001 [US1] `playableContents` and `currentDocument` in `src/features/apps/apps.service.ts`; scenarios in
  `apps.current-document.service.feature` (FR-003, FR-004, FR-006).
- [X] T002 [US1] A preview can hold a draft: `previews.schema.ts` and the repository contract (D6).
- [X] T003 [US1] `createDraft`, `draftDocument` and the storage stand-in in `src/features/previews`; scenarios in
  `previews.draft.service.feature` (FR-002 to FR-005, D7).
- [X] T004 [US1] The route, its mount, the served document and `docs/openapi.yaml`; scenarios in
  `previews.draft.api.feature` (FR-001, FR-003, FR-006).
- [X] T005 [US1] One run in a real browser, and `npm run test:db`; findings in `spec.md`.
- [X] T010 [US1] Fix T003: without a chosen document, the first whose references resolve plays, so one broken document
  does not hide the others.
- [X] T006 PRD: R-20. Fragment `57-prd.md`.
- [X] T007 DEVSPEC: sections 6.2, 17, 19. Fragment `57-devspec.md`.
- [X] T008 TESTSPEC: sections 16, 18, 41. Fragment `57-testspec.md`.
- [X] T009 UISPEC: the pack preview row. Fragment `57-uispec.md`.

Fixes after the security review of 31 December 2026:

- [X] T011 [US1] The public read of `cms-draft/content.json` is limited per IP (60 a minute); scenario in
  `rate-limit.api.feature`.
- [X] T012 [US1] References missing from the language are looked up together (`findExisting`), not one query each;
  scenarios in the phonics and sentence repository contracts and both projection features.
- [X] T013 [US1] The audit log no longer holds a preview's token (packs' previews too); scenarios in
  `previews.draft.api.feature`.
- [X] T014 [US1] Storing a preview removes every expired one; scenario in `previews.repository.feature`.
- [X] T015 [US1] "Nothing reaches the apps" compares both object stores whole, the public document and its versions, the
  revisions, the snapshots and the purges, before and after (seen failing with a write put elsewhere in the store).
- [X] T016 `spec.md`: how the hand check was made, and the project's browser rule.
- [X] T017 `develop` merged (Git Issue #62, slice 2); R-20 says that what is not yet reviewed is in the preview; stamped.
- [X] T018 [US1] After merging Git Issue #58, the comparison of T015 also covers each revision's files and provenance and
  every language's snapshots with their items: a preview takes no snapshot (seen failing with one taken for French).

US2 is built in the web repo (`specs/057-library-preview` there).
