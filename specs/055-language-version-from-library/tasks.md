# Tasks: Create a language version from the library (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #55. Tests are not optional (constitution III): each task
writes its scenarios first and sees them fail, then implements. One commit per task (constitution VIII), fast mode.

## Phase 1: Rules

- [X] T001 [US1] [US2] Match by library key: `src/features/library/library.match.ts` (`matchReferencesByKey`, with a
  `sounds` port), exported from the library's `index.ts` (T002 wires it in `src/app.ts`). Scenarios
  in `library.match.service.feature` (a same-key match per kind, a sound through its letter and phoneme, no target,
  a retired target, no source row, a source row of another language).
- [X] T002 [US1] [US2] [US3] Generation rules: `createLanguageVersion` in `apps.service.ts` with the
  `matchReferences` port, its input (`apps.validation.ts`) and answer (`apps.types.ts`), `generated` in the draft
  sources, the port wired in `src/app.ts`. Scenarios in `apps.language-version.service.feature` (all filled: a
  proposed document's pending draft with the target items, created by the caller, for a session too; an existing
  target document's draft superseding its pending one, its served version unchanged; an existing proposed document
  reused; missing references listed and counted, nothing stored; a dry run stores nothing; a choice fills a reference;
  a choice of another language's item 422; the same language 400; an unknown language 400; no live version 409; a
  proposed source 404; a document without references copied).

## Phase 2: Wiring

- [X] T003 [US1] [US2] Route `POST /api/apps/:id/contents/:contentId/language-version` (editors, session or bearer)
  and `docs/openapi.yaml`. Scenarios in `apps.language-version.api.feature` (201 with `Location` and a proposed
  document's pending draft through the real ports on the seed, the public document not served; a dry run 200; a
  contributor 403; a bad body 400; an unknown app 404).
- [X] T004 [US4] MCP `app_contents_copy_to_language` (edit) and `docs/mcp-tools.md` (70 tools). One scenario
  in `apps.write.mcp.feature`.

## Phase 3: Living documents

- [X] T005 PRD: new R-57 in 6.5, R-24, R-38 and R-56 changed, traceability row; fragment `docs/specs/changes/55-prd.md`.
- [X] T006 DEVSPEC: 19.1 route, 19.3 rules (generation, the match), 28.2 and 28.5 tool counts and the tool, 14.2 the
  match; fragment `docs/specs/changes/55-devspec.md`.
- [X] T007 TESTSPEC: rows for the new feature files and the changed MCP feature; fragment
  `docs/specs/changes/55-testspec.md`.

## Phase 4: Review findings (APPROVE WITH NITS)

Each finding: its scenarios first and seen failing, then the code, one commit.

- [X] T008 [F7, low] Logging: an MCP tool name in the `tool` field stays readable however long (`FIELD_RULES`), a
  secret in it still hidden. Scenario outline in `logging.service.feature` (the 33-character
  `library_list_ui_text_to_translate`).
- [X] T009 [F5, low] The match reads each language's sounds once (by its live letters) instead of two reads per
  sound; the sounds port is `ofGraphemes` only. Scenario in `library.match.service.feature`.
- [X] T010 [F4, low] A sound's text strips the slashes its phoneme may have (`c /k/`, never `c //k//`). Scenario in
  `library.match.service.feature`.
- [X] T011 [F1, medium] `matched[]` (both texts) and `needsChoice[]` (a collision suffix on either side, or a slug
  several target items share, with the candidates) in the match, the service, OpenAPI, the MCP tool and
  `docs/mcp-tools.md`. Scenarios in `library.match.service.feature` and `apps.language-version.service.feature`.
- [ ] T012 [F2, medium] `pendingDraft` on every answer and `supersededDraftId` on a stored one; OpenAPI and the MCP
  output. Scenarios in `apps.language-version.service.feature`.
- [ ] T013 [F3, low] A proposed document's `Location` asks for its draft (`?draft=true&schemaRevision=<n>`). Scenario
  in `apps.language-version.api.feature`.
- [ ] T014 [F6, low] `source` in a content's draft summaries; OpenAPI. Scenarios in `apps.drafts.api.feature` and
  `apps.language-version.service.feature`.
- [ ] T015 DEVSPEC: the review's rules; fragment `docs/specs/changes/55-devspec.md`.
- [ ] T016 TESTSPEC: the changed rows; fragment `docs/specs/changes/55-testspec.md`.
- [ ] T017 PRD: R-57's choice rule and pairings; fragment `docs/specs/changes/55-prd.md`.

UISPEC: unchanged (the API's UISPEC points to the web repo's).
