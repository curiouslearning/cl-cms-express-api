# Feature Specification: MCP admin tools: schema apps, schema versions and asset requirements

**Feature Branch**: `113-mcp-admin-tools` (from `origin/develop` at `00cf274`)

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "MCP admin tools (Git Issue #113, F22): an AI client with an edit token owned by an admin
can register a game's schema app (create, update name/URL/engine link, delete), manage its schema versions (save,
check, import, activate) and write asset requirements (save, dry-run, import, activate) for engines and books, as an
admin can in the web app. Limited by the token owner's role read at call time; hidden from and refused to everyone
else."

**Issue**: [#113](https://github.com/curiouslearning/cl-cms-express-api/issues/113) in
curiouslearning/cl-cms-express-api ("F22 · Full editing through MCP: schema apps and asset requirements"). Roadmap:
CMS Product Features, Staged plan, Stage 1, F22 "Editing through MCP" (partly built: no admin tools until this change).
The folder takes the issue's number: `specs/113-*` was free on `develop` (the earlier tool-count fix of #113 was a
documents-only change without a folder).

**Requirements touched**: R-38 (the MCP tool list gains admin tools, and an admin-only level), R-04 (a token acts as
its owner capped at `user`, except that the MCP admin tools read the owner's own role), R-22, R-23 and R-26 (delivered
through MCP as well as REST and the web app), R-05 (a schema activation through MCP reaches the apps at once, like a
gameplay document write: the same open decision of Git Issue #83). No new id.

## Overview

Schema apps (the games whose gameplay data the CMS checks against a JSON Schema), their schema versions and the asset
requirements of engines and books can only be read through MCP today: every write is admin-only on REST, and an MCP
`edit` token acts as at most a `user`, so MCP had no admin-only level. The product owner decided on 16 Dec 2026 that
these writes become MCP tools limited by the **token owner's role, read at call time**: an `edit` token owned by an
admin sees and can call them; one owned by a user or a contributor does not; no new token permission.

This change adds eleven tools, a new `admin` level in the MCP permission matrix, and the scenarios and documents for
them. Each tool calls the same service the REST route calls, so every rule (names, URLs, engine links, schema checks,
activation blocks, rule validation, base-revision conflicts) is REST's.

| Tool | REST twin | What it does |
|---|---|---|
| `apps_create` | `POST /api/apps` | Registers a schema app (name, URL, optional engine link and first schema definition) |
| `apps_update` | `PATCH /api/apps/:id` | Changes the name, URL or engine link (null unlinks) |
| `apps_delete` | `DELETE /api/apps/:id` | Deletes an app with no gameplay documents |
| `apps_check_schema` | `POST /api/apps/:id/schema/check` | Checks a definition against the app's latest version; stores nothing |
| `apps_import_schema` | `POST /api/apps/:id/schema/import` | Converts an uploaded JSON Schema, or the app URL's, to a checked definition; stores nothing |
| `apps_save_schema_version` | `POST /api/apps/:id/schema/versions` | Saves a definition as the next schema version |
| `apps_activate_schema_version` | `POST /api/apps/:id/schema/versions/:revision/activate` | Activates a version |
| `requirements_save` | `POST /api/requirements/:slug[/cores/:core]` | Saves a requirements list as the next version |
| `requirements_dry_run` | `POST …/dry-run` | Checks unsaved rules against a language; stores nothing |
| `requirements_import` | `POST …/import` | Imports an `asset-requirements.json` file as a version (or reports the equal one) |
| `requirements_activate` | `POST …/versions/:revision/activate` | Activates a requirements version |

## Clarifications

### Session 2026-12-16 (agent, from the issue, the living documents and the code; no human questions were needed)

- Q: How is "admin-only" expressed in the MCP permission matrix? → A: A fourth `requires` level, `admin`: an `edit`
  token whose owner's **current** role is `admin`. It is read from the users table on every request (the resolver
  already re-reads the owner on each call), so a demoted owner loses the tools at once. An `upload` token never gets
  them, whatever its owner's role (the issue: "no new token permission").
- Q: The token's effective role is capped at `user` for an `edit` token (R-04, DEVSPEC 6.4). Does that change? → A:
  No. The cap stays for REST and for every existing tool; the tool context gains the owner's uncapped role
  (`ownerRole`) and only the `admin` level reads it. REST admin-only routes keep refusing every bearer token. That
  difference is recorded in the DEVSPEC and named as a product question in the report (whether REST should follow).
- Q: Do non-admins see the tools in `tools/list`? → A: No ("an edit token owned by an admin sees and can call them; one
  owned by a user or a contributor does not"): `tools/list` hides them, as it hides every tool a token may not call.
- Q: How is a non-admin refused? → A: `FORBIDDEN`, the same answer as any hidden tool, as REST refuses a non-admin with
  403 `FORBIDDEN`. To keep "a hidden tool and a missing one answer alike", an unknown tool name is now `NOT_FOUND`
  only for a caller who may call every tool (an admin's `edit` token); every other caller gets `FORBIDDEN` (before:
  every editor got `NOT_FOUND`).
- Q: Which tools? → A: The issue's "Missing" list: create, update (name, URL, engine link) and delete a schema app;
  save, check, import and activate a schema version; save, dry-run, import and activate engine and book requirements.
  Not the deprecated schema paths (`schema` in a create or update body, `POST …/schema/reload`): they are deprecated
  on REST (RFC 9745 `Deprecation` header) and a new client should not start using them. No new read tools (versions
  lists, activation history, change log): the issue does not ask for them; saving returns the new revision, and
  `apps_list` gives `latestSchemaRevision`.
- Q: Names? → A: `<domain>_<verb>[_<noun>]` in the existing domains: `apps_*` for schema apps and their schema, and
  `requirements_*` beside the three requirements reads. `apps_delete` matches the delete pattern, so it is destructive.
- Q: Annotations? → A: Saves, imports of requirements, activations, create and update are writes (not read-only, not
  idempotent: a repeat makes a new version or a conflict). `apps_check_schema`, `apps_import_schema` and
  `requirements_dry_run` store nothing, so idempotent, but they are not `read` tools (REST keeps them for admins), as
  `app_contents_prepare_version` already is.
- Q: Inputs? → A: The REST bodies, with the path parameters as fields: `appId`, `revision`, `engineSlug`, `coreSlug`
  (optional; leave it out for an engine's own list). The requirements import takes the file as `file`
  (`{ formatVersion: 1, note?, rules }`). The REST validation schemas are reused, so a bad input is refused with the
  same messages REST gives, as `VALIDATION`.
- Q: Outputs? → A: What REST answers: the app (as `GET /api/apps/:id`), the schema version, the check or import
  result, the requirements version (dates as ISO strings) and, for the requirements import, `created`. Delete answers
  `{ appId, deleted: true }`. A schema save that changes nothing answers the existing version (REST's 200), with
  `created: false`; a new one `created: true`.
- Q: Errors the services throw that are 422 (an invalid definition, a schema fetch that failed)? → A: `VALIDATION`,
  with REST's message and details, as the gameplay data tools already map their 422s (PIN P11). Conflicts (a name or
  engine already taken, a stale base revision, an activation blocked by documents, an app with documents) are
  `CONFLICT` with REST's details.
- Q: Write log subjects? → A: `appId` for the apps tools; `engineSlug` (and `coreSlug` for a book) for the
  requirements tools. Every call, refused or not, logs one `mcp tool write` line.
- Q: A schema activation through MCP changes what `/api/public/contents/:id` serves at once. Is that allowed under R-05
  ("nothing a token does may reach the apps before a signed-in person publishes")? → A: It is the same open decision
  R-05 already lists for gameplay documents (Git Issue #83); the issue puts publish and rollback, UI text approval and
  #83's session-only writes out of scope, and decides the admin tools are allowed. The DEVSPEC's table of what a token
  can change gains the row; the report names it.

### Session 2026-12-16, `/speckit-clarify` (agent; 2 questions, answered from the code and the living documents)

- Q: REST refuses an `/api/apps` body above 5 MB, but `/api/mcp` takes 8 MB; must a definition or uploaded schema
  sent to an `apps_*` tool be held to REST's limit? → A: Yes, as `app_contents_*` writes already are: the definition
  (or the uploaded schema) is measured as compact JSON and refused above REST's `/api/apps` limit with `VALIDATION`
  (FR-009). Requirements bodies are bounded by their own rules (at most 100 rules, short fields), so they need no
  extra check.
- Q: Are the admin tools rate-limited like other writes? → A: Yes, with no change: every `tools/call` of a tool that
  is not `requires: read` is charged to the per-owner write bucket (`MCP_WRITE_RATE_MAX`), so the eleven tools are too.

### Analyze (`/speckit-analyze`, 2026-12-16; agent)

- No CRITICAL or HIGH findings; coverage 9 of 9 functional requirements and 4 of 4 success criteria.
- M1 (MEDIUM, coverage): FR-009 was tested only for the schema version tools, though `apps_create` takes a
  definition too → the check is one refinement shared by every definition and schema input; T003's scenario sends an
  uploaded schema over the limit (a valid definition over 5 MB is not practical in a scenario; recorded in T002).
- L1 (LOW, coverage): FR-007 (REST unchanged) had no scenario for an admin's token on REST → T002 checks that REST
  still answers 403 to the same admin `edit` token the tools accept.
- L2 (LOW, coverage): FR-006 (write log) is checked per tool by the authorization scenario that calls every write
  tool once (it reads `registry.tools()`), so T003 and T004 need no log scenario of their own.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An admin's AI client registers and links a schema app (Priority: P1)

An admin asks their AI client to register a new game for gameplay data: name, URL, the engine it belongs to, and
later to rename it, move it to another engine or unlink it, or delete an app made by mistake.

**Why this priority**: Without the app there is nothing to attach a schema or documents to.

**Independent Test**: With an admin's `edit` token, call `apps_create`, `apps_update` and `apps_delete`, and compare
with `GET /api/apps/:id`.

**Acceptance Scenarios**:

1. **Given** an admin's edit token, **When** it calls `apps_create` with a name, URL and engine slug, **Then** the
   result is the app `GET /api/apps/:id` returns, linked to the engine.
2. **Given** an app, **When** `apps_update` sets a new name and `engineSlug: null`, **Then** the app is renamed and
   unlinked, as REST shows.
3. **Given** a name already used, an unknown engine or an engine linked to another app, **Then** the tool answers what
   REST answers (`CONFLICT` or `NOT_FOUND`/`VALIDATION`) with REST's message.
4. **Given** an app without documents, **When** `apps_delete` is called, **Then** it is gone; an app with documents
   is `CONFLICT` and stays.

### User Story 2 - An admin's AI client manages schema versions (Priority: P1)

The admin's client checks a definition, imports a JSON Schema, saves a version and activates it.

**Independent Test**: Check, import, save and activate on FTM's app, comparing with the REST answers.

**Acceptance Scenarios**:

1. **Given** a definition, **When** `apps_check_schema` is called, **Then** the result equals REST's check answer and
   nothing is stored.
2. **Given** an uploaded JSON Schema, **When** `apps_import_schema` is called, **Then** the result equals REST's import
   answer and nothing is stored.
3. **Given** a changed definition and the latest revision as `baseRevision`, **When** `apps_save_schema_version` is
   called, **Then** the new version is the one `GET …/schema/versions/:revision` returns, not active; a stale
   `baseRevision` is `CONFLICT`; an invalid definition is `VALIDATION` with REST's details.
4. **Given** a saved version every document has a version for, **When** `apps_activate_schema_version` is called,
   **Then** it is active, as REST shows; a version documents lack is `CONFLICT` (activation blocked).

### User Story 3 - An admin's AI client writes asset requirements (Priority: P1)

The admin's client dry-runs rules against a language, saves them, activates the version, and imports a requirements
file, for an engine or a book.

**Acceptance Scenarios**:

1. **Given** rules and a language, **When** `requirements_dry_run` is called, **Then** the result equals REST's
   dry-run answer and nothing is saved.
2. **When** `requirements_save` is called, **Then** the result is the new version as
   `GET /api/requirements/:slug/versions/:revision` returns it; a stale `baseRevision` is `CONFLICT`; bad rules are
   `VALIDATION` with REST's messages.
3. **When** `requirements_activate` is called with that revision, **Then** `requirements_get` returns it.
4. **When** `requirements_import` is given a file, **Then** a version is saved (`created: true`); the same file again
   answers the existing version with `created: false`.
5. The same for a book (`coreSlug`).

### User Story 4 - Everyone else neither sees nor can call the admin tools (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an `edit` token owned by a user or a contributor, or any `upload` token, **When** it lists the tools,
   **Then** no admin tool is listed; **When** it calls one, **Then** `FORBIDDEN`, and nothing changes.
2. **Given** an admin's `edit` token, **When** the owner is demoted to `user`, **Then** the next list hides the admin
   tools and calls are refused.
3. **Given** a caller who may not call every tool, **When** it calls a name no tool has, **Then** `FORBIDDEN` (as a
   hidden tool); an admin's `edit` token gets `NOT_FOUND`.
4. Every admin tool call is logged once as `mcp tool write` with its subject and the token id, nothing secret.

### Edge Cases

- An `upload` token owned by an admin: no admin tools (permission first).
- A REST admin-only route with an admin's `edit` token: still 403 (unchanged; REST keeps the cap).
- `apps_import_schema` with `from: "app-url"` fetches the app URL once, as REST does; a fetch failure is `VALIDATION`.
- `requirements_*` for an unknown engine or book: `NOT_FOUND`, naming the tools that list them.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The MCP permission matrix MUST gain the level `admin`: callable only by an `edit` token whose owner's
  current role is `admin`, read on every request.
- **FR-002**: `tools/list` MUST hide `admin` tools from every other caller, and a call MUST answer `FORBIDDEN` without
  running the tool.
- **FR-003**: An unknown tool name MUST answer `FORBIDDEN` to every caller that may not call every tool, and
  `NOT_FOUND` only to one that may.
- **FR-004**: The eleven tools of the overview MUST exist with `requires: admin`, each calling the service its REST
  twin calls, with the REST body's validation, and answering what REST answers (as described in Clarifications).
- **FR-005**: A service 422 MUST become `VALIDATION` with REST's message and details; conflicts `CONFLICT` with
  REST's details; unknown ids `NOT_FOUND` with a next step naming the listing tool.
- **FR-006**: Every call of these tools MUST log one `mcp tool write` line with `appId`, or `engineSlug` (and
  `coreSlug`), and the outcome.
- **FR-007**: REST behaviour MUST NOT change: the bearer cap and the admin-only route guards stay.
- **FR-008**: `docs/mcp-tools.md`, the PRD, the DEVSPEC and the TESTSPEC MUST describe the tools, the `admin` level and
  the new tool count (67).
- **FR-009**: A definition or uploaded schema above REST's `/api/apps` body limit (5 MB as compact JSON) MUST be
  refused with `VALIDATION` before the service is called.

### Key Entities

- **Tool context**: gains the owner's current, uncapped role (`ownerRole`) next to the capped `role`.

## Success Criteria *(mandatory)*

- **SC-001**: An admin's AI client can take a new game from nothing to an app with an active schema and an active
  requirements list without the web app.
- **SC-002**: No caller other than an admin's `edit` token sees or calls any of the eleven tools (checked over every
  registered tool, not a hand-written list).
- **SC-003**: For each tool, the result matches REST's answer for the same request.
- **SC-004**: The MCP contract test passes with 67 tools catalogued.

## Assumptions

- Admin-only REST operations stay as they are; only MCP gains the admin level.
- The web app needs no change (it calls REST).
- No migration: no stored data changes.
- Out of scope (issue): publish and rollback, UI text approval, #83's session-only writes, users and tokens, manifests,
  review; the deprecated schema paths; new read tools.
