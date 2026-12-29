# Tasks: Recording and upload worklist, slice 1 (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [contracts/worklist.md](contracts/worklist.md). Issue #41. Each task writes
its scenarios first and sees them fail, then implements. One commit per task (constitution VIII), fast mode. In order: each
task needs the one before it.

## Phase 1: Setup

None: no dependency, no schema change.

## Phase 2: Foundational

- [X] T001 `OpenedLibrary.toRecord()` in `src/features/library/library.read.service.ts`: the items missing audio (UI text and
  phonemes left out), a letter with its unrecorded sounds; scenarios in `library.service.feature`.

## Phase 3: User Stories 1 and 3 - the list, and what each game needs (P1, P2)

**Independent test**: `npx jest src/features/recording-worklist`.

- [X] T002 [US1] [US3] `src/features/recording-worklist/recording-worklist.service.ts`, `.types.ts`, `.validation.ts`: items,
  who needs them, order, filters, paging, counts, games; `checkMany` of `src/features/language-assets` takes an opened
  library; scenarios in `recording-worklist.service.feature` and `language-assets.service.feature`.
- [X] T003 [US1] [US2] `GET /api/languages/{code}/worklist`: `recording-worklist.routes.ts`, `index.ts`, the mount in
  `src/app.ts`, `docs/openapi.yaml`; scenarios in `recording-worklist.api.feature` (the read, its access, its errors, an
  editor's upload and a token's draft).

## Phase 4: User Story 4 - MCP (P2)

- [X] T004 [US4] `recording_worklist_get`: `src/features/recording-worklist/mcp/`, registered in `src/app.ts`,
  `docs/mcp-tools.md`; scenarios in `recording-worklist.mcp.feature`.

## Phase 5: Living documents (fragments in `docs/specs/changes/`)

- [X] T005 DEVSPEC: sections 6.2, 14.2, 22, 28.5, 35, new section 42; fragment `41-devspec.md`.
- [X] T006 PRD: new R-63 and its traceability row, section 5's tool count; fragment `41-prd.md`.
- [X] T007 TESTSPEC: the new feature files' rows; fragment `41-testspec.md`.
- [X] T009 Full gates, finding 1: the first scenario of `recording-worklist.api.feature` fails on Postgres, as `db:seed` loads
  no app-list override and the game has its plain title there; the scenario stores the mock data's overrides first.
- [X] T010 The folder takes the next free number, 173 (it was `specs/041-recording-worklist`), with the references to it.
- [X] T008 TESTSPEC section 42: the branch's full gates; fragment `41-testspec-42.md`.

## Phase 6: The review's findings (2026-12-29)

- [X] T011 M1: a game needs an item only while the rule it fails is short; `short` per game.
- [X] T012 M2: an item that a recording alone cannot make pass (its text is too long) is not needed; `maxStones` still is.
- [X] T013 M3: only recordings waiting for review count, per sound for a letter: `pendingDraft` for `pendingMediaDrafts`.
- [X] T014 M4: an opened library filters and sorts each list once, not once a page.
- [X] T015 L1: `notInLibrary` described as what it is, an upper bound.
- [X] T016 L2: `toRecord` described as an upper bound when letters share a sound.
- [X] T017 L3: the contract and the tool say to read again from offset 0 after an upload.
- [X] T018 L4: DEVSPEC 14.2 lists what an opened library answers.
- [X] T019 L5: the MCP tool takes a language code in any case, as REST does.
- [X] T020 L6: the MCP tool's page is at most 100 items.
- [X] T021 L8: the scenarios the review missed.
- [X] T022 The full gates again; the entry in `41-testspec-42.md`.

## Phase 7: The second review's findings (2026-12-30)

- [X] T023 6: only a blocking `audioRequired` check makes an item needed; one that only warns does not.
- [X] T024 The full gates again; the entry in `41-testspec-42.md`.
- [X] T025 `develop` with #178, #40 and #182 merged in: the full gates again; the entry in `41-testspec-42.md`.

## Dependencies and strategy

T001 → T002 → T003 → T004 → T005 to T007 → T009 → T010 → T008 → T011 to T025. No two tasks run in parallel. T001 to T003 alone are a releasable slice.
