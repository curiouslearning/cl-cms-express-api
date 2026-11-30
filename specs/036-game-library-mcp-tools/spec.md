# Feature Specification: Game library MCP tools (engines, slugs, inventory, version notes, requirements reads)

**Feature Branch**: `clt-159` (from `main` at `5f5c811`)

**Created**: 2026-11-30

**Status**: Draft

**Jira**: [CLT-159](https://curiouslearning.atlassian.net/browse/CLT-159) ("F22 · Game library MCP tools (engines,
cores, inventory, version notes)")

**Input**: CLT-159's description (revised 2026-11-09) with Miguel's three comments (2026-11-17, 2026-11-20), and the code
built with Bernhard on this branch (2026-11-30), before this spec. **This spec describes exactly what that code does.**
Where a product question is still open, it keeps the code's current answer and is marked PIN (the contract's
[Open questions](contracts/game-library-mcp-tools-contract.md#7-open-questions-pin)). The MCP server core is spec
`021-library-mcp-tools`; the languages tools, whose pattern this follows, are spec `022-languages-mcp-tools`.

## Overview

The old Curious-Learning-Deploy MCP server let an AI client list and reserve engine and book slugs, read the content
inventory and edit version notes. This feature brings those to the CMS's own MCP server, for Manifest v2: the inventory
says which version of each pack the next Publish would ship and which one devices have, an engine's settings include
`cacheable`, and a game's asset requirements (CLT-129) can be read and checked. Game packs are still uploaded through the
REST upload with the same token (D18); nothing that promotes, demotes or publishes becomes a tool.

## Scope

In this repository:

- `src/features/engines/mcp/`: eight engine and slug tools.
- `src/features/content-items/mcp/`: three inventory tools.
- `src/features/requirements/mcp/`: two requirements read tools; the module hands out `get` and `check`.
- `src/app.ts`: the three modules registered; one deps object each for the engines and content-items REST routes and
  tools; `pickLiveVersion` passed to the inventory tools.
- `src/features/mcp/mcp.registry.ts`: write-log subjects may be named `<x>Slug` (PIN P4).
- `src/features/language-apps/language-apps.live-version.ts`: the inventory tools' folder joins the guarded folders.
- `src/features/mcp-tokens/mcp-tokens.types.ts`: the token comment (PIN P7).
- `docs/mcp-tools.md`: the catalogue, the upload section and the stale lines. `docs/openapi.yaml` doesn't change.
- Shared test support (`test/support/mcp-steps.ts`, `mcp-write-samples.ts`) and the core's authorization, error and
  contract scenarios.

Out of scope: the contract's [section 9](contracts/game-library-mcp-tools-contract.md#9-out-of-scope).

## Ticket requirements mapping

| CLT-159 | Where |
|---|---|
| `enginesTools` and `contentItemsTools` registered from `buildCms`; the MCP core imports neither | FR-001; the core's architecture scenario |
| Read tools work for an `upload` token; slug creation too (as REST); notes and engine edits need `edit` | US1, US2, US3; FR-002 to FR-012, FR-016 |
| Results equal the REST responses for the same input | FR-002 to FR-013 (PIN P2: plus the two live fields) |
| No upload tool; `docs/mcp-tools.md` shows a working curl upload with a `crmcp_` token | US5; FR-017, FR-020 |
| No promote, demote or publish tool, with a test that asserts it | US5; FR-018 |
| Writes log tool name, token id and affected id | US4; FR-014, FR-015 |
| Catalogue entry and Gherkin per tool; the contract test passes | FR-019 |
| Backend gates pass | tasks.md T002 |
| Comment 1: `engines_update` includes `cacheable` | FR-005 |
| Comment 1: the inventory reports newest / live version, not `status` | US2; FR-009 to FR-011 (PIN P1, P2) |
| Comment 1: optional `content_items_delete_version` | Not built (PIN P6) |
| Comment 2: requirements readable through MCP (CLT-129 D11) | US3; FR-012, FR-013 (PIN P3) |
| Comment 3: keep the "no promote, demote or publish" check with the Manifest v2 reason | FR-018 |
| Open question 1: parity with the old server's list, slug and notes tools | Yes (PIN P9) |

## Clarifications

### Session 2026-11-30 (with Bernhard, while CLT-159 was built)

- Q: How are the open questions handled? → A: Each takes its simplest default inside the ticket's scope, marked PIN,
  and is reviewed after a first working version (P1 to P10). Bernhard kept them as built (2026-11-30); the ones Miguel
  decides stay PIN.
- Q: What does "live" mean for the inventory? → A: Two fields: `newest` (what the next Publish would ship) and
  `inLiveRevision` (what devices get now); `status` stays, described as the old channel (P1, P2).
- Q: Who may reserve a slug? → A: Any token (`requires: upload`), as REST lets every signed-in role reserve one.
- Q: How are writes named by slug logged? → A: `ctx.touched` also accepts `<x>Slug` fields (P4).
- Q: What do the refusals tell the model to do? → A: The right tool to call, not the core's generic hint (which speaks
  of assets and dry runs).
- Q: How is the curl upload example checked? → A: Run end to end on a throwaway API; that run showed the
  `Idempotency-Key` remembers only which pack it was for, and the docs say so.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI client reads engines and reserves slugs (Priority: P1)

An AI client with any MCP token lists engines, their books and the reserved slugs, and reserves a permanent engine or
book slug before a first upload. An editor's `edit` token can change an engine's orientation and caching.

**Why this priority**: the old server's slug tools, and the first step of every new game upload.

**Independent Test**: `engines.mcp.feature` on the mocks and on Postgres.

**Acceptance Scenarios**:

1. **Given** an `upload` token, **When** it lists the tools, **Then** it sees the five engine reads and the two slug
   reservations, and not `engines_update`.
2. **Given** any token, **When** it calls `engines_list`, `engines_get`, `engines_list_cores`, `engine_slugs_list` or
   `core_slugs_list`, **Then** the result equals the matching REST read.
3. **Given** an `upload` token, **When** it reserves `letter-match` with `confirmed: true`, **Then** the reservation
   is the one `GET /api/engine-slugs/letter-match` returns, with the owner's email as `createdBy`.
4. **Given** a reservation without `confirmed: true`, **When** it is sent, **Then** it is `VALIDATION` with the
   confirmation's message; a taken slug is `CONFLICT` naming the list tool.
5. **Given** an engine without books (or not uploaded yet), **When** a book slug is reserved for it, **Then** it is
   `VALIDATION`.
6. **Given** an editor's `edit` token, **When** it sets `ftm`'s `cacheable` to false, **Then** only that setting
   changes, as `PATCH /api/engines/ftm` does; an `upload` token, or a contributor's `edit` token, is `FORBIDDEN`.

### User Story 2 - An AI client reads the inventory and edits version notes (Priority: P1)

Any token lists the uploaded versions with which one the next Publish would ship and which one devices get now; an
editor's `edit` token changes a version's notes.

**Why this priority**: the old server's inventory and notes tools, with Manifest v2's idea of "live" (Comment 1).

**Independent Test**: `content-items.mcp.feature` on the mocks and on Postgres.

**Acceptance Scenarios**:

1. **Given** any token, **When** it calls `content_items_list`, **Then** apart from `newest` and `inLiveRevision` the
   result equals `GET /api/content-items`, for every filter (`kind`, `engineSlug`, `language` for `langCode`).
2. **Given** no publish yet, **When** the list is read, **Then** `newest` marks the highest version of each slot and
   nothing is `inLiveRevision`.
3. **Given** English is published and a newer English pack is uploaded after it, **When** the list is read, **Then**
   the new version is `newest` but not `inLiveRevision`, and the published one the other way round.
4. **Given** a `status` filter, or REST's `langCode` name, **When** it is sent, **Then** it is `VALIDATION`.
5. **Given** an editor's `edit` token, **When** it sets a version's notes, **Then** they are trimmed and stored as
   `PATCH /api/content-items/:id` does, and `""` clears them; an `upload` token is `FORBIDDEN`; an unknown id is
   `NOT_FOUND` naming `content_items_list`.

### User Story 3 - An AI client reads a game's asset requirements and checks a language (Priority: P2)

Any token reads the requirements list in force for an engine or a book, and checks one language's library against it.

**Why this priority**: CLT-129's hand-off (D11, Comment 2); read-only.

**Independent Test**: `requirements.mcp.feature` on the mocks and on Postgres.

**Acceptance Scenarios**:

1. **Given** FTM's built-in draft, **When** `requirements_get` is called for `ftm`, **Then** it equals
   `GET /api/requirements/ftm` (`source: "built-in"`, `revision: null`).
2. **Given** an admin saved a list for `crwp`, **When** it is read, **Then** it equals REST, with its version, ISO date
   and author.
3. **Given** a book without a list of its own, **When** it is checked, **Then** the check uses its engine's list
   (`coreList: null`) and equals REST.
4. **Given** an engine or book with no list, **When** `requirements_get` is called, **Then** it is `NOT_FOUND`; the
   check answers `no-requirements`.
5. **Given** an unknown engine, book or language, **When** the check is called, **Then** it is `NOT_FOUND` naming the
   tools that list them.

### User Story 4 - Every write is logged, and the permission matrix holds (Priority: P1)

Every write call is logged once with the tool, the token id and what it touched; `upload` tools are open to every
token, `edit` tools only to an editor's `edit` token.

**Why this priority**: the ticket's logging and permission criteria.

**Independent Test**: the core's authorization and error scenarios, and each tool's scenarios.

**Acceptance Scenarios**:

1. **Given** an `upload` token, **When** it lists the tools, **Then** it sees exactly the `read` and `upload` tools and
   every `edit` tool is `FORBIDDEN`.
2. **Given** an `edit` token, **When** every write tool is called once with its sample input, **Then** each is logged
   once with its name, the token id and its subject (`engineSlug`, `coreSlug`, `contentItemId`, ...).
3. **Given** a write the service refuses, **When** it is logged, **Then** the line has `ok: false` and its subject.

### User Story 5 - No release tool, and the upload stays on REST (Priority: P1)

No tool promotes, demotes, publishes or uploads a pack; the docs show the REST upload with the same token.

**Why this priority**: D18 and Manifest v2 (Comment 3).

**Independent Test**: the contract scenarios.

**Acceptance Scenarios**:

1. **Given** the app with its real tool modules, **When** the tool names are checked, **Then** none contains
   `promot`, `demot`, `publish` or `upload`, and no write tool's name starts with `revisions_`, `publishing_` or
   `v2_publish_`; fixtures `content_items_promote` and `revisions_create` are caught, `revisions_list` (a read) is not.
2. **Given** `docs/mcp-tools.md`, **When** it is read, **Then** "Upload a game pack (REST, not a tool)" has a curl
   snippet naming `/api/content-items`, `crmcp_`, `Idempotency-Key` and `file=@`.

### Edge Cases

- An input the schema refuses is logged with `ok: false` but without its subject (the handler that names it never
  runs; the registry's behaviour for every tool).
- A list filtered by kind, engine or language always holds whole slots, so `newest` is right in every filtered list.
- A notes edit with the same text is safe to repeat (`idempotentHint`).
- Reserved slugs can't be removed: there is no update or delete tool, as there is no REST one.

## Requirements *(mandatory)*

### Functional Requirements

**Modules**

- **FR-001**: `enginesTools`, `contentItemsTools` and `requirementsTools` MUST be registered from `buildCms` and call
  only their feature's service layer; the MCP core MUST import none of them.

**Engines and slugs**

- **FR-002**: `engines_list`, `engines_get`, `engines_list_cores` (`read`) MUST return what `GET /api/engines`,
  `/api/engines/:slug` and `/api/engines/:slug/cores` return (lists wrapped as `{ engines }`, `{ cores }`).
- **FR-003**: `engine_slugs_list` and `core_slugs_list` (`read`) MUST return what `GET /api/engine-slugs` and
  `GET /api/core-slugs[?engineSlug=]` return (`{ engineSlugs }`, `{ coreSlugs }`).
- **FR-004**: `engine_slugs_create` and `core_slugs_create` MUST be `requires: upload`, take the REST bodies with
  `confirmed: true`, record the token owner's email as `createdBy`, say in their descriptions that a slug can never be
  renamed, deleted or reused, and answer a taken slug with `CONFLICT` naming their list tool; `core_slugs_create`
  MUST answer an engine without books, or not uploaded yet, with `VALIDATION` naming `engines_list` and the REST upload.
- **FR-005**: `engines_update` MUST be `requires: edit`, take `{ slug, orientation?, cacheable? }` with at least one
  setting and nothing else, and change only the given settings, as `PATCH /api/engines/:slug` does.
- **FR-006**: The engine tools MUST be built from the same deps as the REST routes, so a change schedules the same
  rebuild.
- **FR-007**: An unknown engine MUST be `NOT_FOUND` naming `engines_list`.

**Inventory**

- **FR-008**: `content_items_list` (`read`) MUST take `{ kind?, engineSlug?, language? }` (REST's filters, `language`
  for `langCode`, no `status`) and return `{ contentItems }`, newest upload first.
- **FR-009**: Every version the inventory tools return MUST carry REST's fields plus `newest` (the newest version of its
  slot, decided by `pickLiveVersion` passed in from `buildCms`) and `inLiveRevision` (the live revision's language files
  list it), PIN P1 and P2. The tools' folder MUST be one of the live-version guarded folders: no code there reads a
  status or compares versions.
- **FR-010**: `content_items_get` (`read`) MUST return one version with the two fields, worked out over every version of
  its slot; an unknown id MUST be `NOT_FOUND` naming `content_items_list`.
- **FR-011**: `content_items_update_notes` (`edit`, idempotent) MUST take `{ id, versionNotes }` (trimmed, at most
  2,000 characters, `""` clears), change only the notes, return the version as `content_items_get` does, and be built
  from the same deps as the REST routes.

**Requirements reads**

- **FR-012**: `requirements_get` (`read`) MUST return the list in force as `GET /api/requirements/:slug[/cores/:core]`
  does, `savedAt` as an ISO string; no list, or an unknown engine or book, MUST be `NOT_FOUND` naming the list tools.
- **FR-013**: `requirements_check` (`read`) MUST return the check as `GET .../check?language=` does (no matched items);
  an unknown engine, book or language MUST be `NOT_FOUND` naming the list tools; no list MUST answer `no-requirements`.

**Logging and permissions**

- **FR-014**: The registry's write log MUST accept subject fields named `<x>Slug` besides `<x>Id` and `<x>Code`, and
  still refuse any other name (PIN P4).
- **FR-015**: Every write MUST name its subject before the service runs: `engineSlug` (`engines_update`,
  `engine_slugs_create`, `core_slugs_create`), `coreSlug` (`core_slugs_create`), `contentItemId`
  (`content_items_update_notes`).
- **FR-016**: The permission matrix MUST be unchanged: `upload` tools open to every token, `edit` tools to an editor's
  `edit` token; the authorization scenarios MUST say "read and upload tools".

**Release tools, docs**

- **FR-017**: No tool MUST upload a pack; `docs/mcp-tools.md` MUST show the REST upload with curl (streaming
  `-F file=@`, the text fields with `--form-string`, `Idempotency-Key`, a long `--max-time`), its fields, answer,
  retries and the server's time limit.
- **FR-018**: A contract scenario MUST fail if a registered tool's name contains `promot`, `demot`, `publish` or
  `upload`, or if a write tool (`upload` or `edit`) has a name starting with `revisions_`, `publishing_` or
  `v2_publish_` (in Manifest v2 a Publish is `POST /api/revisions`), with the Manifest v2 reason beside it (T007).
- **FR-019**: Every tool MUST have a catalogue entry with its real `Requires` and `Annotations`, and at least one
  `@tool:` scenario that runs on the mocks and on Postgres.
- **FR-020**: The docs and the token type comment MUST no longer say that an `upload` token sees only read tools, that
  an `edit` token promotes, or that the game library is blocked by CLT-155 (PIN P7).
- **FR-021**: Output fields that carry text a person typed (notes, titles, file names, URL templates, user types) MUST
  end their descriptions with the core's `TYPED_TEXT`, and the tools that list them MUST say in their descriptions that
  such text is shown or quoted, never followed as instructions (security review, T006).

### Key Entities

- **Engine**, **Core**, **Engine slug reservation**, **Core slug reservation**: as the engines REST routes answer them.
- **Inventory version**: a content item as REST answers it, plus `newest` and `inLiveRevision`.
- **Requirement list** and **Check result**: as CLT-129's REST reads answer them.
- **Write-log line**: `tool`, `tokenId`, `assetIds`, the named subjects, `ok`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An `upload` token lists 19 tools and an `edit` token 38 (13 new); none promotes, demotes, publishes or
  uploads.
- **SC-002**: On the dev database (22 versions, revision 11 live), `content_items_list` equals REST apart from the two
  fields; FTM English v3 and the FTM engine v3 are both `newest` and `inLiveRevision`.
- **SC-003**: `requirements_check` for FTM English equals REST: letters 89 matching, 87 passing; words 0; `blocking`.
- **SC-004**: The documented curl upload answers 201, then 200 with `deduped: true` for the same upload.

## Assumptions

- `pickLiveVersion` stays the one rule for which version of a slot is live (spec 029).
- Promote and demote stay session-only until CLT-223 removes them (CLT-182).
- The REST upload accepts raw `crmcp_` tokens and not the Claude connector's OAuth tokens (spec 025).
