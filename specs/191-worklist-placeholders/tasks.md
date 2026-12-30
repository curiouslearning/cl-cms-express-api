---
description: "Tasks for Git Issue 41, slice 3 (API)"
---

# Tasks: Recording and upload worklist, slice 3 (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [contracts/worklist.md](contracts/worklist.md). Each task writes its
scenarios first and sees them fail. One commit per task, `<type>(191-worklist-placeholders): <TaskID> <summary>`, fast mode.

## Phase 1: Foundational

- [X] T001 The internal check carries each rule's words: `requirements` (`AssetCheck`) and `language-assets` (`checkMany`);
  public answers unchanged. Scenarios in `requirements.lists.service.feature` and `language-assets.service.feature`.

## Phase 2: User Stories 1 to 3 - the lines (P1, P2)

**Independent test**: `npx jest src/features/recording-worklist`.

- [X] T002 [US1] [US2] [US3] `toCreate` in `recording-worklist.service.ts`, `.types.ts`, the MCP output, `docs/openapi.yaml` and
  `docs/mcp-tools.md`. Scenarios in the service, API (the lines, and a created word that takes one's place) and MCP features.

## Phase 3: The documents (fragments in `docs/specs/changes/`)

- [X] T003 PRD: R-63; fragment `41-prd.md`.
- [X] T004 DEVSPEC: sections 22, 35 and 42; fragment `41-devspec.md`.
- [X] T005 TESTSPEC: section 49; fragment `41-testspec.md`.

## Phase 4: The checks

- [X] T006 The full gates; the TESTSPEC section 42 entry (fragment `41-testspec-42.md`).

## Phase 5: The independent review's findings (one commit each)

- [X] T007 M1: `upTo` leaves out items over a blocking longest text (not with `allMustPass`, which `checkMany` now carries).
  Scenarios in `recording-worklist.service.feature` and `language-assets.service.feature`.
- [X] T008 M2: an MCP scenario with a game that asks for items, compared with REST.
- [ ] T009 L2: what a blocking `maxStones` means for a line, in `spec.md`.
- [ ] T010 The full gates again; the TESTSPEC section 42 entry.

UISPEC: unchanged (screens are in the web repository). T001 → T002 → T003 to T005 → T006 → T007 to T010.
