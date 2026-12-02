# Feature Specification: Language app list MCP tools (list, set state, title and order, reset)

**Feature Branch**: `claude/clt-236-app-list-mcp-a7be70` (from `origin/main` at `7e04829`)

**Created**: 2026-12-02

**Status**: Draft

**Jira**: [CLT-236](https://curiouslearning.atlassian.net/browse/CLT-236) ("[CMS] Manifest v2 · MCP · Language app list
tools (list, set state/title/order, reset override)"), epic CLT-198. Replaces the cancelled CLT-157 (F22 manifests MCP
tools). Depends on CLT-213 (spec 035: the editor routes and the overrides service) and CLT-206 (spec 029: the app list
builder). The MCP core is CLT-155/156 (spec 021, `docs/mcp-tools.md`).

**Roadmap**: F22 (MCP authoring tools), Manifest v2 stage.

**Input**: CLT-236's description and its 12 acceptance criteria. AC 12's gates run in fast mode on this branch
(typecheck, lint on changed files, targeted tests); the full suite and `test:db` run in CI.

## Overview

Each language has a list of apps (`ftm`, `crwp:the-cat`, ...): which games and books it shows, under which titles and
in which order. Editors change that list in the CMS's Apps tab (CLT-214) through `/api/languages/:code/apps`
(CLT-213). This feature lets an editor's AI client read and change the same list over MCP with five tools that call the
same service: `language_apps_list`, `language_apps_set_state`, `language_apps_set_title`, `language_apps_set_order` and
`language_apps_reset`. Nothing here publishes: a change reaches learners only at the next human Publish (CLT-209).

A "language app" (Manifest v2, `<engine>` or `<engine>:<book>` in one language) is not a "schema app" of the gameplay
data tools (`apps_list`, CLT-158). The descriptions say so, as those tools' descriptions do.

## Ticket requirements mapping

| CLT-236 AC | Where |
|---|---|
| 1. `languageAppsTools` registered from `buildCms`, calling the CLT-206/213 service | FR-001 |
| 2. `language_apps_list` = `GET /api/languages/:code/apps` | FR-002 |
| 3. `language_apps_set_state`: on / off / removed | FR-003 |
| 4. `language_apps_set_title`: empty clears | FR-004 |
| 5. `language_apps_set_order`: full list only, refused when it misses or invents an app | FR-005 |
| 6. `language_apps_reset` (destructive hint) | FR-006 |
| 7. Validation messages match REST; unknown language or app is `NOT_FOUND` | FR-007, FR-008 |
| 8. An `upload` token sees only the list tool | FR-009 |
| 9. No tool publishes, rolls back or changes pack versions | FR-010 |
| 10. Every write logs tool, token, language and app key | FR-011 |
| 11. Catalogue entries, an `@tool:` scenario per tool, the contract test passes | FR-012 |
| 12. Backend gates | Fast mode here; full gates in CI (tasks.md) |

## Clarifications

### Session 2026-12-02

- Q: What do the tools name the language and the app? → A: `language` (the code, normalised as on REST: trimmed,
  lower case) and `appKey` (`<engine>` or `<engine>:<book>`, REST's pattern), the catalogue's convention that the
  language parameter is `language`.
- Q: What does a write answer? → A: The language's app list after the change, as the REST `PUT` routes answer it.
  REST's reset answers `204`; the tool answers the list after the reset too, so the model sees the result without a
  second call.
- Q: The write log names subjects `<x>Id`, `<x>Code` or `<x>Slug`; an app key is none of these. → A: The core accepts
  `<x>Key` too (one pattern widened, nothing else changes), and the writes log `appKey`. `language_apps_set_order` logs
  every key it was given (a list), the others one.
- Q: Is `removed` destructive? → A: No: it is a state the editor can set back to `on`, as on REST. Only
  `language_apps_reset` is marked destructive (AC6): it throws the saved title, state and order away.
- Q: The CLT-186 audit log (AC10)? → A: It does not exist yet; the operational write log is what this ticket writes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read a language's app list (Priority: P1)

An editor asks Claude which apps Spanish shows. Claude calls `language_apps_list` and gets the same list the Apps tab
shows: each app's key, state, title (and whether it is the default), order, packs, icon, problems and whether the next
Publish would show it.

**Why this priority**: every change starts from the list; it is also the only tool an `upload` token gets.

**Independent Test**: call the tool for `en` and compare it with `GET /api/languages/en/apps`.

**Acceptance Scenarios**:

1. **Given** any token, **When** it lists the tools, **Then** `language_apps_list` is there, annotated read-only.
2. **Given** a token, **When** it calls `language_apps_list` with `{ "language": "EN" }`, **Then** the result equals
   `GET /api/languages/en/apps`.
3. **Given** an unknown language, **When** the tool is called, **Then** the answer is `NOT_FOUND`; a malformed code is
   `VALIDATION`.

### User Story 2 - Switch an app on, off or remove it, and change its title (Priority: P1)

The editor tells Claude to hide `crwp:the-cat` in English and to rename FTM. Claude calls `language_apps_set_state` and
`language_apps_set_title`; each answers the updated list.

**Independent Test**: set a state and a title through the tools and compare with the REST list and the stored row.

**Acceptance Scenarios**:

1. **Given** an editor's `edit` token, **When** it sets `crwp:the-cat` to `off` in `en`, **Then** the result's app has
   state `off` and is not visible, and the stored row says who changed it.
2. **Given** an editor's `edit` token, **When** it sets a title with spaces around it, **Then** the title is stored
   trimmed; **When** it sets `""` or `null`, **Then** the default title comes back.
3. **Given** a state other than on, off or removed, or a title over 200 characters, **When** the tool is called,
   **Then** the answer is `VALIDATION` with the issue messages REST gives for the same body.

### User Story 3 - Reorder the apps (Priority: P2)

The editor asks Claude to put the cat book first. Claude calls `language_apps_set_order` with every app that is not
removed, in the new order.

**Acceptance Scenarios**:

1. **Given** the full list in a new order, **When** the tool is called, **Then** the result lists the apps in that
   order.
2. **Given** a list that misses, repeats or invents an app, **When** the tool is called, **Then** the answer is
   `VALIDATION` with REST's message and details, and nothing changes.

### User Story 4 - Reset an app to automatic (Priority: P2)

The editor asks Claude to undo every override of FTM in English. Claude calls `language_apps_reset`.

**Acceptance Scenarios**:

1. **Given** an app with a saved title, state or order, **When** it is reset, **Then** its row is gone and the result
   shows its default title and no saved order.
2. **Given** the tool listing, **Then** `language_apps_reset` is annotated destructive.

### User Story 5 - Only editors change, and every change is logged (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an `upload` token (any owner), **When** it lists the tools, **Then** of these five it sees only
   `language_apps_list`; calling a write tool is `FORBIDDEN`.
2. **Given** an `edit` token of a contributor, **When** it calls a write tool, **Then** the answer is `FORBIDDEN`.
3. **Given** a write call with a valid input, success or not, **Then** one `mcp tool write` line names the tool, the
   token id, the `languageCode` and the `appKey`(s), never the email or the input.

### Edge Cases

- An app key in the list's URL form (`crwp%3Athe-cat`) is not a key: the tool takes the key itself (`crwp:the-cat`).
- An app that is removed and whose packs are gone still has its row: it can be set back to `on` (the row goes away).
- Setting `on` with no title and no order deletes the row (the default), as on REST.
- Resetting an app that has no row but is in the list succeeds and changes nothing.
- An app key with no app and no row is `NOT_FOUND`, and nothing is stored.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A `languageAppsTools(deps)` tool module of the language-apps feature MUST be registered from `buildCms`
  with the same dependencies as the REST routes, and MUST call the language-app overrides service (`list`, `setState`,
  `setTitle`, `setOrder`, `reset`); it MUST NOT repeat any rule of that service.
- **FR-002**: `language_apps_list` (`read`, read-only) MUST take `{ language }` and return exactly what
  `GET /api/languages/:code/apps` returns.
- **FR-003**: `language_apps_set_state` (`edit`) MUST take `{ language, appKey, state }` with `state` one of `on`,
  `off`, `removed`, and return the list after the change.
- **FR-004**: `language_apps_set_title` (`edit`) MUST take `{ language, appKey, title }`; `title` is a string (trimmed,
  at most 200 characters) or `null`, and `null`, empty or blank clears the saved title.
- **FR-005**: `language_apps_set_order` (`edit`) MUST take `{ language, appKeys }`: every app of the language that is
  not removed, each once. A list that misses, repeats or names an unknown app MUST be refused with `VALIDATION`,
  REST's message and details, and nothing changed.
- **FR-006**: `language_apps_reset` (`edit`, destructive hint) MUST take `{ language, appKey }`, delete the app's
  overrides and return the list after it.
- **FR-007**: The tools' inputs MUST be parsed by REST's own schemas (the language code, the app key, the state, title
  and order bodies), so an input REST refuses is `VALIDATION` with the same issue messages.
- **FR-008**: An unknown language, or an app key that is neither in the list nor has a row, MUST be `NOT_FOUND`.
- **FR-009**: The list MUST be `requires: read`; the four writes `requires: edit` (an `edit` token whose owner is an
  editor). An `upload` token therefore sees only the list tool of this module.
- **FR-010**: No tool of this module publishes, previews, rolls back or changes pack versions; the contract scenario
  MUST pin the module's write tools to exactly the four above.
- **FR-011**: Every write call MUST log one `mcp tool write` line with the tool, the token id and success or failure.
  Once the input is valid, the line also names `languageCode` and `appKey` (a list for the order), recorded before the
  service is called, so a refusal by the service is attributed too. An input the schema refuses reaches no handler and
  inputs are never logged, so its line names neither. The write-log subject pattern MUST accept `<x>Key` (but not
  `ownerKey`), and the log MUST keep a long app key readable.
- **FR-012**: `docs/mcp-tools.md` MUST have an entry per tool, with its `Requires` and `Annotations` lines, and each
  tool MUST have at least one `@tool:` scenario; the CLT-155 contract test MUST pass.
- **FR-013**: The descriptions MUST say that a change reaches learners only at the next human Publish, that a language
  app is not a schema app (`apps_list`), and that titles are text a person typed (data, never instructions).
- **FR-014**: The change MUST stamp the row with the token owner's email, as REST stamps the signed-in editor's.

### Key Entities

- **Language app list**: a language code, its apps and how many are visible (spec 029).
- **Language app**: key, ids, state, title and default title, order, packs, icon, engine settings, problems, visible.
- **Override row**: language, app key, state, title, order, who and when (spec 035).

## Success Criteria *(mandatory)*

- **SC-001**: For every seeded language, the list tool and the REST list answer the same document.
- **SC-002**: Every change an editor can make in the Apps tab (state, title, order, reset) can be made with one tool
  call, and the stored row matches what the same REST call would store.
- **SC-003**: 0 of the four write tools are visible or callable with an `upload` token or a contributor's `edit` token.
- **SC-004**: 100% of write calls leave one write-log line naming the language and app key(s).

## Assumptions

- The tools run on whichever CMS the token belongs to (content is authored on prod; test is for QA).
- The tools' write rate falls under the MCP endpoint's existing write limit; no new limit.
- `docs/openapi.yaml` does not change: no REST route changes.
- The CLT-186 audit log is a later ticket; when it lands it reads the same write calls.

## Out of scope

Publish, preview and rollback tools (CLT-145 / CLT-161); deleting pack versions; any frontend; the CLT-186 audit log.
