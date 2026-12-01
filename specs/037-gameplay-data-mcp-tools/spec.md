# Feature Specification: Gameplay data MCP tools (schema apps, their active schema and their documents)

**Feature Branch**: `clt-158` (from `main` at `91feac1`)

**Created**: 2026-12-01

**Status**: Draft

**Jira**: [CLT-158](https://curiouslearning.atlassian.net/browse/CLT-158) ("F22 · Gameplay data MCP tools (apps and
schemas read, contents list, get, create, update, delete, versions)")

**Input**: CLT-158's description (revised 2026-11-09 with the tech lead's decisions D16 and D17) with Miguel's two
comments (2026-11-17, 2026-11-20), and the code built with Bernhard on this branch (2026-12-01), before this spec. **This
spec describes exactly what that code does.** Where a product question is still open, it keeps the code's current
answer and is marked PIN (the contract's [Open questions](contracts/gameplay-data-mcp-tools-contract.md#7-open-questions-pin)).
The MCP server core is spec `021-library-mcp-tools`; the game library tools, whose pattern this follows, are spec
`036-game-library-mcp-tools`; the apps feature and its content versions are specs `010` and `017`.

## Overview

The apps feature stores each game's gameplay data ("app contents": levels, feedback texts and the like, one document per
name and language) and checks every save against the game's JSON Schema. Editors edit those documents in the content
editor. This feature lets an AI client do the same through the CMS's MCP server: list the schema apps, read an app's
active schema so it can build valid data, and list, read, create, change, delete, prepare and re-resolve documents, with
the same rules as REST. Documents are big (FTM's English file is 263 KB as compact JSON), so a read can select one part
by JSON pointer and a value above a size limit comes back as an outline of its parts; a change can replace one value by
pointer. App and schema management stays REST-only, for admins.

A "schema app" here is not a Manifest v2 language app (`ftm::spanish`, the language-apps feature, CLT-236): the tool
descriptions say so (Miguel's glossary note, PIN P8).

## Scope

In this repository:

- `src/features/apps/mcp/`: the nine tools (`apps.tools.ts`), their Zod schemas (`apps.tool-schemas.ts`) and the size
  limit and outline (`apps.slice.ts`); `src/features/apps/index.ts` hands out the module's service and schema versions
  service and exports `appsTools`.
- `src/shared/json-pointer.ts`: RFC 6901 pointers (parse, read, replace), with its unit scenarios.
- `src/features/mcp/mcp.config.ts`: `maxResultBytes` and `DEFAULT_MAX_RESULT_BYTES`; `src/config/env.ts` and
  `app-options.ts`: `MCP_MAX_RESULT_BYTES`; `env.README.md`, `.env.example`.
- `src/app.ts`: `appsTools` registered with the apps module's services and the limit.
- `docs/mcp-tools.md` (the catalogue section and the lines it changes), `docs/claude-connector.md` (one line).
  `docs/openapi.yaml` doesn't change: no REST route changes.
- Shared test support (`test/support/mcp-steps.ts`, `mcp-write-samples.ts`), the contract scenarios and the config
  scenarios.

Out of scope: the contract's [section 9](contracts/gameplay-data-mcp-tools-contract.md#9-out-of-scope).

## Ticket requirements mapping

| CLT-158 | Where |
|---|---|
| `appsTools(deps)` registered from `buildCms`; MCP core has no apps imports | FR-001; the core's architecture scenario |
| The tools exist, call `apps.service`, reuse `apps.validation.ts` | FR-002 to FR-013 (the version tools are deferred: Comment 2) |
| `apps_get_schema` returns the active schema; invalid `data` refused with the same messages as REST | FR-003, FR-014 (PIN P11) |
| Update follows the PATCH rules (new version on `data`; rename-only writes none) | FR-010 |
| An `upload` token sees only read tools; no tool performs an admin action | FR-017, FR-018 |
| A 1 MB document round-trips through create and get | FR-022 (PIN P4) |
| `app_contents_get` with `path` returns only that slice; above `MCP_MAX_RESULT_BYTES`, `truncated: true`, an outline, no `data` | FR-005 to FR-008 (PIN P2) |
| `app_contents_update` with `{ path, value }` replaces only that value, validates the whole document, writes one version | FR-010 (PIN P5) |
| `src/shared/json-pointer.ts` has unit tests (`~0`/`~1`, array indices, missing path error) | FR-006 (PIN P7) |
| Writes log tool name, token id, app id and content id | FR-015 |
| Catalogue entries and Gherkin scenarios per tool; contract test passes | FR-021 |
| Backend gates pass | tasks.md T002 |
| Comment 1: "apps" means schema apps, not Manifest v2 app ids | FR-020 (PIN P8) |
| Comment 2: `app_contents_list_versions` and `app_contents_get_version` move to the next iteration | Not built (contract section 9) |
| Open question 1: which feature ticket owns this | Not answered in the code; nothing here waits on it |

## Clarifications

### Session 2026-12-01 (with Bernhard, while CLT-158 was built)

- Q: How are the open questions handled? → A: Each takes its simplest default inside the ticket's scope, marked PIN,
  and is reviewed after a first working version (P1 to P11). Bernhard kept them all as built (2026-12-01); the ones
  Miguel decides stay PIN.
- Q: A content write is served on the public URL at once (CLT-226): do the tools need a guard beyond `edit`? → A: Not
  in this ticket: they do what REST already lets the same token do, and their descriptions say a write is served at once
  (P1).
- Q: The ticket's 1 MB round trip and the 256 KB read limit clash. → A: The document goes in with one create and comes
  back in parts, following the outlines; no test raises the limit (P4).
- Q: What do the write tools send back? → A: The document without its data, with its size (P3).
- Q: The core answers the apps service's 422s as "failed unexpectedly". → A: The apps tools turn them into `VALIDATION`
  with REST's message and details; the core stays as it is (P11).
- Q: What do the refusals tell the model to do? → A: The right tool to call, not the core's generic hint (which speaks
  of assets and dry runs).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI client finds a game's schema and reads its documents (Priority: P1)

Any MCP token lists the schema apps, reads an app's active schema, lists its documents and reads one, whole or one part
at a time.

**Why this priority**: everything else starts here: the model needs the schema to build valid data and the document to
change it.

**Independent Test**: `apps.mcp.feature` on the mocks and on Postgres.

**Acceptance Scenarios**:

1. **Given** any token, **When** it calls `apps_list`, `apps_get_schema` or `app_contents_list`, **Then** the result
   equals `GET /api/apps`, `GET /api/apps/:id/schema` or `GET /api/apps/:id/contents` (with `language` for `?lang=`).
2. **Given** any token, **When** it calls `app_contents_get` without a path, **Then** apart from `path`, `type`,
   `bytes`, `limitBytes` and `truncated` the result equals `GET /api/apps/:id/contents/:contentId`.
3. **Given** a path such as `/Levels/2` or `/Levels/0/Puzzles/0/targetstones`, **When** it is read, **Then** `data` is
   that part of the REST document and `bytes` its size.
4. **Given** a pointer that names nothing, **When** it is read, **Then** it is `NOT_FOUND` saying what is there instead
   ("the value at "/Levels" is an array of 3 items (its indices are 0 to 2)") and naming a shorter path; text that is not
   a pointer is `VALIDATION`.
5. **Given** an unknown app, document or revision, **When** it is read, **Then** it is `NOT_FOUND` naming `apps_list` or
   `app_contents_list`.

### User Story 2 - An AI client reads a document too big for one answer (Priority: P1)

A value above `MCP_MAX_RESULT_BYTES` comes back as an outline of its parts, and the model reads it part by part.

**Why this priority**: FTM's language files are above the 256 KB limit (D16).

**Independent Test**: `apps.mcp.feature` (limits of 2,000 and 10 bytes) and `apps.slice.service.feature`.

**Acceptance Scenarios**:

1. **Given** a limit of 2,000 bytes and the 4.6 KB starter document, **When** it is read whole, **Then** there is no
   `data`, `truncated` is true, `count` is 9, and `outline` lists the nine keys in order, each with its pointer, type,
   size and (for a container) child count, and `hint` names the next call.
2. **Given** that outline, **When** `/Levels` is read, **Then** it is an outline of its 3 levels, and `/Levels/1` comes
   back whole, equal to the REST document's.
3. **Given** a single string above the limit, **When** it is read, **Then** the outline is empty and the hint says it
   can't be read under that limit.
4. **Given** an array of 1,500 items above the limit, **When** it is read, **Then** the outline lists the first 1,000
   and `count` is 1,500.

### User Story 3 - An AI client creates and changes documents (Priority: P1)

An editor's `edit` token creates a document, changes it whole or one value at a time, prepares it for a schema
revision, re-resolves it and deletes it, with REST's rules.

**Why this priority**: the ticket's goal; CLT-133's AI pre-populate will use these tools.

**Independent Test**: `apps.write.mcp.feature` on the mocks and on Postgres.

**Acceptance Scenarios**:

1. **Given** an editor's `edit` token, **When** it creates a document, **Then** the result is the new document without
   its data, apart from `bytes` equal to `GET .../contents/:contentId` without `data`, and REST holds the document sent.
2. **Given** a document the schema refuses, **When** it is created or changed, **Then** it is `VALIDATION` with the
   message and details REST's 422 has for the same body, and nothing is saved.
3. **Given** `path` and `value`, **When** the document is changed, **Then** only that value changes, one new version is
   written with `basedOnVersionId` set to the version it was read from, and the public URL serves it at once.
4. **Given** a path that names nothing, **When** it is changed, **Then** it is `NOT_FOUND` saying a path change never
   adds; `path` with `data`, `path` without `value`, `value` without `path`, `""` as `path`, and `basedOnVersionId`
   with `path` are `VALIDATION`.
5. **Given** a rename alone, **When** it is sent, **Then** no version is written.
6. **Given** a name already used in that language, **When** a document is created, **Then** it is `CONFLICT` with
   REST's message, naming `app_contents_list` and not a dry run.
7. **Given** `app_contents_prepare_version` for revision 1, **When** it is called, **Then** it answers `ok`, `issues`
   and the copy (under the limit, read in parts with its own `path`), and stores nothing.
8. **Given** `app_contents_resolve`, **When** it is called, **Then** a new version with `source: "re-resolve"` is
   written.
9. **Given** `app_contents_delete`, **When** it is called, **Then** the document and its public URL answer 404, and a
   second delete is `NOT_FOUND`.

### User Story 4 - The edit tools stay with editors and never manage apps or schemas (Priority: P1)

**Why this priority**: an MCP token never acts above an editor (spec 021); app and schema management is admin-only.

**Independent Test**: `apps.write.mcp.feature`, `apps.tools.guard.service.feature`, `mcp.contract.feature`,
`mcp.authorization.mcp.feature`.

**Acceptance Scenarios**:

1. **Given** an `upload` token, or a contributor's `edit` token, **When** it calls any of the five edit tools, **Then**
   it is `FORBIDDEN`; an `upload` token lists the four reads and none of the five edits.
2. **Given** the app with its real tool modules, **When** the tool names are checked, **Then** no write tool's name
   starts with `apps_`, no name contains `activate`, `import`, `reload` or `schema_version`, and the `app_contents_`
   write tools are exactly the five of this feature.
3. **Given** the tools built on services that record each call, **When** each tool is called once, **Then** they call
   only the document methods and `getActive`, never `createApp`, `updateApp`, `deleteApp`, `reloadSchema`, `save`,
   `saveDefinition`, `activate`, `check` or `importSchema`.
4. **Given** every write tool called once with its sample, **When** the log is read, **Then** each wrote one
   `mcp tool write` line with its name, the token id, `appId` and `contentId`.

### User Story 5 - A 1 MB document goes in whole and comes back in parts (Priority: P2)

**Why this priority**: the ticket's large-document criterion, against the read limit (PIN P4).

**Independent Test**: `apps.large.mcp.feature` on the mocks and on Postgres, over HTTP.

**Acceptance Scenarios**:

1. **Given** a document of at least 1 MB with 5 levels under the read limit, **When** it is created with one
   `app_contents_create` through `POST /api/mcp`, **Then** the answer has no data and gives its size, and REST holds the
   whole document.
2. **Given** that document, **When** it is read back following the outlines, **Then** it takes 15 reads (2 outlines),
   every part read whole is at most the limit, and the parts put together equal the document.

### Edge Cases

- An input the schema refuses is logged with `ok: false` but without its subject (the handler that names it never runs;
  the registry's behaviour for every tool).
- Two edits at the same time: the later one wins, as on REST (`basedOnVersionId` must be a version of the document,
  but isn't checked to be the newest).
- A path change without `schemaRevision` is saved for the active revision, even when `get` shows an older revision's
  version (a document with `schemaOutdated`).
- A document with no version for a schema revision can't be changed by path for that revision (`NOT_FOUND`): prepare
  it and send the copy as `data`.
- Keys with `/` or `~` get escaped pointers in an outline (`/a~1b`, `/m~0n`); `constructor` and `__proto__` are never
  the prototype's.
- An answer carries its data twice (structured content and its JSON text), so it can be about twice the limit.
- A document above 5 MB is refused, as REST refuses its body, also when a path change would make it that big.

## Requirements *(mandatory)*

### Functional Requirements

**Module**

- **FR-001**: `appsTools` MUST be registered from `buildCms` with the apps module's own service and schema versions
  service (the ones the REST routes use, PIN P9) and the read limit; the tools MUST call only those services, and the
  MCP core MUST import nothing of the apps feature.

**Reads**

- **FR-002**: `apps_list` (`read`) MUST return `GET /api/apps` as `{ apps }`.
- **FR-003**: `apps_get_schema` (`read`, `{ appId }`) MUST return `GET /api/apps/:id/schema`; an unknown app, or one with
  no schema yet, MUST be `NOT_FOUND` naming `apps_list`.
- **FR-004**: `app_contents_list` (`read`, `{ appId, language? }`) MUST return `GET /api/apps/:id/contents[?lang=]` as
  `{ contents }`, `language` matched exactly; an unknown app MUST be `NOT_FOUND` naming `apps_list`.
- **FR-005**: `app_contents_get` (`read`, `{ appId, contentId, schemaRevision?, path? }`) MUST return
  `GET /api/apps/:id/contents/:contentId[?schemaRevision=]` with `data` replaced by the value at `path` (the whole
  document by default) and `path`, `type`, `bytes`, `limitBytes`, `truncated` added; an unknown document, or one with no
  version for `schemaRevision`, MUST be `NOT_FOUND` naming `app_contents_list`.

**Large documents (D16)**

- **FR-006**: `src/shared/json-pointer.ts` MUST parse RFC 6901 pointers (`~1` before `~0`), read and replace the value
  one names (own keys only; array indices without leading zeros; no `-`), copy only the containers on the way when
  replacing, and refuse a missing value with a message saying what is there instead (PIN P7). A malformed `path` MUST be
  `VALIDATION`; one that names nothing MUST be `NOT_FOUND` naming a shorter path.
- **FR-007**: A value whose compact JSON (UTF-8) is above `MCP_MAX_RESULT_BYTES` MUST come back without `data`, with
  `truncated: true`, `count` (its children), `outline` (the first 1,000 children in order, each `path`, `key`, `type`,
  `bytes`, and `count` for a container) and a `hint` naming the tool to call again (PIN P2). The limit applies to
  `app_contents_get` and `app_contents_prepare_version`; `apps_get_schema` returns REST's whole answer.
- **FR-008**: `MCP_MAX_RESULT_BYTES` MUST default to 262,144, be a positive integer (start-up fails otherwise), reach the
  tools through `McpConfig.maxResultBytes`, and be documented in `env.README.md` and `.env.example`.

**Writes**

- **FR-009**: `app_contents_create` (`edit`, `{ appId, name, language, data, schemaRevision? }`) MUST create as
  `POST /api/apps/:id/contents` does and return the document without `data`, with `bytes` (PIN P3).
- **FR-010**: `app_contents_update` (`edit`) MUST follow REST's PATCH rules (`data` or a language change writes one
  version for the target revision; a rename alone writes none; a revision or a base version needs data). With
  `{ path, value }` instead of `data`, it MUST read the document as `app_contents_get` shows it for the same
  `schemaRevision`, replace that existing value, and save the whole document through the same PATCH path with
  `basedOnVersionId` set to the version it read (PIN P5); `path` with `data`, `path` without `value`, `value` without
  `path`, `""` as `path`, and `basedOnVersionId` with `path` MUST be `VALIDATION`. Without `schemaRevision`, a path change is saved for the active
  revision. It returns as FR-009.
- **FR-011**: `app_contents_delete` (`edit`, `{ appId, contentId }`) MUST delete as REST does, return
  `{ appId, contentId, deleted: true }`, and set `destructiveHint` by hand (PIN P6).
- **FR-012**: `app_contents_prepare_version` (`edit`, idempotent, `{ appId, contentId, schemaRevision, fromVersionId?,
  path? }`) MUST answer as `POST .../versions/prepare` does (`ok`, every problem as `issues`, `basedOnVersionId`), with
  the copy under the limit (FR-007), and store nothing.
- **FR-013**: `app_contents_resolve` (`edit`, `{ appId, contentId, schemaRevision? }`) MUST re-resolve as
  `POST .../resolve` does and return as FR-009.
- **FR-014**: The service MUST stay the only check of a document against the schema. A refusal it answers with a 422
  (`CONTENT_INVALID`, `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN`) MUST be `VALIDATION` with REST's message and
  details unchanged and a next step (PIN P11); a name already used MUST be `CONFLICT` naming `app_contents_list`; a
  missing version for a revision (409) MUST name `app_contents_prepare_version`.
- **FR-015**: Every write MUST log `appId` and `contentId` on its `mcp tool write` line (the create adds the new id once
  it exists).
- **FR-016**: The create, update and resolve descriptions MUST say that a write for the active revision is served at
  once on the document's public URL (PIN P1), and `docs/mcp-tools.md` MUST tell people to keep the client asking
  before each such write and to read its `path` and `value` (security review, finding 1).

**Permissions and guards**

- **FR-017**: The four reads MUST be `requires: read`; the five edits `requires: edit` (an editor's `edit` token), as the
  REST routes are editor-only.
- **FR-018**: No tool MUST manage apps or schemas: no write tool named `apps_…`; no tool name containing `activate`,
  `import`, `reload` or `schema_version`; the tools MUST call no admin method of the apps services (a guard scenario on
  recording services).
- **FR-019**: URLs in results MUST be absolute (`PUBLIC_API_BASE`, else the `/api/mcp` request's origin).
- **FR-020**: App names, document names, documents and outline keys MUST end their output descriptions with the core's
  `TYPED_TEXT`, and the tools that return them MUST say such text is data; every description MUST say a schema app is
  not a Manifest v2 language app (PIN P8). Inputs say `language`; results keep REST's `langCode`.

**Docs and the round trip**

- **FR-021**: Every tool MUST have a catalogue entry with its real `Requires` and `Annotations` and at least one
  `@tool:` scenario that runs on the mocks and on Postgres; `docs/mcp-tools.md` MUST describe the limit, the outline,
  the path change, the 1 MB case and the deferred version tools.
- **FR-022**: A document of at least 1 MB MUST go in with one `app_contents_create` through `POST /api/mcp` and come
  back, following the outlines, equal to what was sent (PIN P4).
- **FR-023**: A create or an update MUST refuse to save a document whose compact JSON is above REST's body limit for
  `/api/apps` (5 MB, 5,242,880 bytes), with `VALIDATION`, whether it came whole as `data` or from a path change
  (T005: `/api/mcp` takes 8 MB bodies, so without it MCP could save what REST refuses).

### Key Entities

- **Schema app**, **Schema version**, **Document** (app content) and **Content version**: as the apps REST routes
  answer them.
- **Document slice**: the value at a pointer, whole, or an outline of its children above the limit.
- **Outline entry**: a child's pointer, key, JSON type, size and child count.
- **Write-log line**: `tool`, `tokenId`, `assetIds` (empty), `appId`, `contentId`, `ok`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An `upload` token lists 23 tools and an `edit` token 47 (9 new); none manages apps or schemas.
- **SC-002**: On the dev database, FTM English (263,340 bytes) read whole is an outline of its 9 keys, `/Levels` an
  outline of 150 levels, and `/Levels/0` comes back whole (1,251 bytes).
- **SC-003**: A 1 MB document round-trips in 15 reads in the scenario; on the dev API, `CLT-158/ftm-english-1mb.json`
  (1,210,628 bytes) went in with one call and came back equal in 16.
- **SC-004**: A value the schema refuses gets the same message and details as REST's 422 for the same document.

## Assumptions

- The apps service stays the only place a document is checked against its schema.
- A content write is served on the public URL as soon as it is for the active revision (CLT-226 may change that for
  REST and these tools alike).
- `MCP_RATE_MAX` (120 requests a minute) and `MCP_WRITE_RATE_MAX` (30 writes) stay the limits a client works within.
