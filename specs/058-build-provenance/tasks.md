# Tasks: Build provenance, first part (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #58. Scenarios first, seen failing. One commit per task, light mode, in order.

- [X] T001 [US1] Which assets each game uses (FR-001): `language-assets` answers `uses`; scenarios in `language-assets.service.feature`.
- [X] T002 [US1] The library's record of a language (FR-001 to FR-003): the two repository reads with their contracts, and
  `library.provenance.service`.
- [X] T003 [US1] [US2] Migration `0050_build-provenance` with its down; the columns in the records and mocks (FR-008).
- [X] T011 The migration takes number `0050`, which no other branch needs any more (done before T004).
- [X] T004 [US1] A Publish records its provenance, a rollback copies it, a failure warns (FR-001, FR-002, FR-004); `findShipping`.
- [X] T005 [US2] An upload records its checksum and role (FR-005).
- [X] T006 [US3] `GET /api/content-items/{id}/provenance` with `docs/openapi.yaml` (FR-006, FR-007).
- [X] T012 [US1] [US2] The rollback scenarios know migration `0050`, and one shows its guard (done after T006).
- [X] T007 [US3] The tool `content_items_get_provenance` with `docs/mcp-tools.md`.
- [X] T008 PRD: R-66, section 5, traceability; fragment `58-prd.md`.
- [X] T009 DEVSPEC: sections 6.3.1, 8.2, 14.2, 16, 22, 25, 28.5, 33; fragment `58-devspec.md`.
- [X] T010 TESTSPEC: the scenarios and the traceability; fragment `58-testspec.md`.

## After the review (each its own commit, fast mode)

- [X] T013 A scenario over HTTP: publish, empty the language, delete it: refused (the owner decided on 2026-12-31 that it stays so).
- [X] T014 The refusal to delete a language names snapshots, and says so when they are the only reason; `docs/openapi.yaml`,
  `languages_delete` and `docs/mcp-tools.md`.
- [X] T015 A Publish keeps its snapshot in the transaction that records it as published, so a failed one leaves none.
- [X] T016 DEVSPEC 12.2, 14.2, 25.2 and `spec.md`; fragment `58-devspec.md`.
- [X] T017 TESTSPEC: the new scenarios; fragment `58-testspec.md`.

## After the second review (each its own commit, fast mode)

- [X] T018 The latest snapshot is the one of the newest library, whatever its number; `spec.md` and DEVSPEC 14.2.
- [X] T019 A snapshot that fails in SQL undoes itself alone, and the mock refuses the same draft.
- [ ] T020 `docs/mcp-tools.md`: `languages_delete` rewrapped.
- [ ] T021 Fragments and TESTSPEC; then the stamp.
