# Feature Specification: MCP: what core data a game is missing for a language

**Feature Branch**: `086-mcp-game-gaps` (from `085-mcp-publish-status` at `204c64c`, stacked on PR #94)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "MCP: what core data a game is missing for a language (GitHub issue #86). One read tool
answering which graphemes, words, sounds and images a game still needs in a language's library, built on the
requirements check and the activity library data the API already has. Read-only. Results depend on the asset-set rule
being settled in issue #72."

**Issue**: [#86](https://github.com/curiouslearning/cl-cms-express-api/issues/86) in
curiouslearning/cl-cms-express-api; milestone Release (Manifest v2), Cutover Plan MVP 2 ("what core data is a game
missing for a language") and MVP 1 (the library gap check per game fork). Extends F22 (MCP tools) and F26 (asset
requirements); not a roadmap stage feature.

**Requirements touched**: R-38 (the MCP tool list gains a gap read), R-27 (the requirements check, read through MCP),
R-29 (the language app entry, read only). No new id: the tool exposes R-27's check, focused on what is missing.

## Overview

`requirements_check` answers every rule of a game's requirements for a language, passing ones included. A content team
asking "what does Feed The Monster still need in Swahili?" wants only the gaps: how many more letters, sounds, words
are needed, and which items exist but fail a check (no recording, too long, too many stones). This feature adds one
read tool, `requirements_list_missing`, that answers just that, grouped by asset type, with the language's app entry
for the game (is it on, visible, what blocks it), and a cap on how many failing items it lists per rule.

## Clarifications

### Session 2026-12-11 (agent, from the issue, the living documents and the code; no human questions were needed)

- Q: What is "a game"? → A: An engine (`engineSlug`), or one book of it (`coreSlug`), as the requirements and
  activity library name them. Its language app key is `<engine>` or `<engine>:<book>`.
- Q: Which data says what is missing? → A: The requirements check (R-27) of that game or book in the language: per
  rule, `short` (how many more passing items are needed) and the items that fail a check. Nothing new is invented.
- Q: "Graphemes, words, sounds and images"? → A: Graphemes, words, phonemes (sounds), syllables and sentences are the
  rule asset types; a missing recording (`audioRequired`) is a missing sound of an item. No requirement rule checks
  images today, so the tool reports none and its description says so; adding an image check is a requirements change
  (out of scope).
- Q: What does "activity library data" add? → A: The language's app entry for the game (spec 029 app list, which the
  activity library's language tier shows): `appKey`, `appId`, `state`, `visible` and its `problems`, or null when the
  language has no language pack of the game. It is read through a port wired in `src/app.ts`, not by importing the
  activity library or language apps internals.
- Q: Issue #72 (asset-set rule)? → A: The tool does not compute the asset set and does not change that rule. Its
  description and catalogue entry say that the answers are only reliable once #72 settles which assets the language's
  games use.
- Q: Result size? → A: Rules that are complete are left out; each listed rule names at most `maxItemsPerRule` failing
  items (default 50, 1 to 200) and gives `failingTotal` and `failingTruncated`.
- Q: Errors? → A: As `requirements_check`: an unknown engine, book or language is `NOT_FOUND` naming `engines_list`,
  `engines_list_cores` and `languages_list`; a game with no list answers `status: "no-requirements"`, not an error.
- Q: Who may call it? → A: Any token (`requires: read`); nothing is written or logged as a write.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - What a game still needs in a language (Priority: P1)

A content lead asks "what does FTM still need in English?". The client calls `requirements_list_missing` with
`{ engineSlug: "ftm", language: "en" }` and answers per asset type how many more items are needed, how many lack a
recording, and which items fail which check, plus whether FTM is on and visible in English.

**Independent Test**: call the tool and compare it with `GET /api/requirements/ftm/check?language=en`.

**Acceptance Scenarios**:

1. **Given** any token, **When** it lists the tools, **Then** `requirements_list_missing` is listed, read-only, and its
   description names issue #72.
2. **Given** FTM's built-in list, **When** the tool is called for English, **Then** `status` equals the REST check's,
   the listed rules are exactly the REST check's rules whose status is not `complete`, each with the same `needed`,
   `passing` and `short`, and `app.appKey` is `ftm`.
3. **Given** a game with no list (crwp), **When** the tool is called, **Then** `status` is `no-requirements` and
   `rules` and `byType` are empty.

### User Story 2 - Bounded answers (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a rule with many failing items, **When** the tool is called with `maxItemsPerRule: 1`, **Then** each
   listed rule names at most one item, `failingTotal` is the full count, and `failingTruncated` is true where items
   were left out.

### User Story 3 - Clear errors (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an unknown engine, book or language, **When** the tool is called, **Then** it is `NOT_FOUND` naming
   `languages_list`.
2. **Given** a missing language, an empty engine, `maxItemsPerRule` outside 1 to 200 or any other field, **Then** it
   is `VALIDATION`.

### Edge Cases

- The language has no language pack of the game: `app` is null; the check still runs.
- A book without its own list is checked against its engine's list (as `requirements_check`).
- A rule is short and also has failing items: both are reported.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The MCP server MUST offer a read tool `requirements_list_missing` to every token (`requires: read`,
  read-only, idempotent, not destructive).
- **FR-002**: Input `{ engineSlug, coreSlug?, language, maxItemsPerRule? }`, strict; `maxItemsPerRule` 1 to 200,
  default 50.
- **FR-003**: It MUST answer `engineSlug`, `coreSlug`, `languageCode`, `status` (the REST check's) and `rules`: the
  check's rules whose status is not `complete`, each with `key`, `label`, `assetType`, `origin`, `needed`, `matching`,
  `passing`, `short`, `status`, `failing` (at most `maxItemsPerRule` items `{ key, text, failed }`), `failingTotal`
  and `failingTruncated`.
- **FR-004**: It MUST answer `byType`: per asset type with a listed rule, `short` (summed), `missingAudio` (items
  failing `audioRequired`) and `failingItems` (distinct failing keys).
- **FR-005**: It MUST answer `app`: the language's app entry for the game (`appKey`, `appId`, `state`, `visible`,
  `problems`) or null.
- **FR-006**: Errors as `requirements_check`; no list is `no-requirements`, not an error.
- **FR-007**: The description and catalogue entry MUST say that images are not checked by any rule, that a sound means
  a phoneme or a missing recording, and that results depend on the asset-set rule of issue #72.
- **FR-008**: Item texts are text a person typed; their description MUST say so.
- **FR-009**: Catalogue entry in `docs/mcp-tools.md` and scenarios tagged `@tool:requirements_list_missing`.

### Key Entities

- **Gap rule**: a requirement rule that is not complete in the language, with what is short and what fails.
- **Type summary**: the gap per asset type.
- **App entry**: the language's app for the game, from the app list.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: One call answers what a game still needs in a language, per asset type.
- **SC-002**: The counts equal the REST check's in 100% of the scenarios.
- **SC-003**: No answer lists more than `maxItemsPerRule` failing items for a rule.

## Assumptions

- The requirements service is reused unchanged; the app entry comes from the language apps builder through a port.
- Issue #72 may change which assets count; this tool follows whatever the requirements check answers.
- Fast mode applies; `test:db` is not run locally (no Postgres) and must run before merge.
