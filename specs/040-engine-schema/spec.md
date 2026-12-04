# Feature Specification: One gameplay data schema per engine

**Feature Branch**: `claude/clt-133-engine-schema-790297` (from `origin/main` at `7e04829`)

**Created**: 2026-12-02

**Status**: Draft

**Jira**: [CLT-133](https://curiouslearning.atlassian.net/browse/CLT-133) ("[CMS] F9 · Schema-driven authoring: per-game
gameplay data schema + AI pre-populate"). Roadmap: **Stage 2, F9** (its first item), started early because its
stakeholder questions are mostly answered. F8 (structure editor, CLT-134), F7 (language version from the library,
CLT-135) and F28 (custom game editors, CLT-140) build on it.

**Input**: CLT-133's description, acceptance criteria and Miguel's three comments (code recommendation 2026-11-04,
glossary note 2026-11-17, audit 2026-11-20), and the stakeholders' answers in the CMS open-questions doc, relayed by
George (covering for Miguel):

- "The data schema (JSON format for the games) is at the engine level. Can't think of a reason for it at a lower level,
  at least not yet." → one schema per **engine**, not per core (book) or core version.
- AI pre-fill: "dealer's choice".
- Are game asset requirements (CLT-129) generated from the schema? "not sure what this means" (George has asked again
  with the question reworded).

The apps feature (specs `010`, `017`, `037`) is what exists today: each **schema app** (`/api/apps`) owns versioned,
activated gameplay data schemas (builder, import, compile to JSON Schema 2020-12) and one gameplay data document per
name and language, validated on every save. Engines (`/api/engines`) and their asset requirements (spec `030`) are
separate, and nothing ties an app to an engine.

## Overview

A game's gameplay data schema belongs to its **engine**. This feature ties each schema app to at most one engine, and
each engine to at most one schema app, so "the engine's schema" is the active schema version of the app linked to it.
An admin links an app to an engine when creating it or later; anyone signed in reads an engine's schema at
`GET /api/engines/{slug}/schema`. Everything the apps feature already does (builder, import, versions, activation,
documents, validation, public documents, the MCP tools) keeps working unchanged: the link only adds a field and a read.

Why a link and not a move: the schemas, their versions and every document already live under app ids that the web app,
the games' public document URLs (`/api/public/contents/{id}`) and the MCP tools use. Moving them under engines would
break those clients and the previous image (expand/contract). A one-to-one link gives the engine-level model now, and
a later release can make the link required (contract step) once every app is linked.

## Scope

In this repository: the apps feature (the link, its validation and rules, its column and migration, the app types and
the `apps_list` MCP output), the engines feature (the `GET /api/engines/{slug}/schema` read through a port), the wiring
in `src/app.ts`, `docs/openapi.yaml`, `docs/mcp-tools.md` and the README's apps section.

Not in this repository: the web app (Game library schema panel, the link in the app settings, the structure editor).

## Ticket requirements mapping

| CLT-133 | Where |
|---|---|
| AC1 "Schema registered per game core (on upload or via builder/import), versioned and activated" | Per **engine** (stakeholder answer): FR-001 to FR-008. Builder/import, versions and activation already exist (spec 017) and now apply to the engine's schema through the link. "On upload": follow-up FU-3 |
| AC2 "Field types can reference language-library asset types … beyond grapheme/word/sound" | Follow-up FU-2 (see Clarifications) |
| AC3 "Edit + review UI generated from the schema" | Web app; the compiled authoring schema it renders from already exists (spec 017) and is what FR-006 returns |
| AC4 "AI pre-populate … landing as a draft" | Follow-up FU-1 (stakeholders: "dealer's choice") |
| AC5 "Validation against schema on every save" | Already true (spec 017, every content write; spec 037 for MCP writes); unchanged, FR-010 |
| Comment 1: link an app to a game core | FR-001 to FR-005, at the engine level (stakeholder answer) |
| Comment 3 (audit): keep requirements separate from the schema | FR-011 |
| Open question "One app per core, or per core version?" | Neither: one per engine (stakeholder answer) |
| Open question "Should requirements be generated from the schema?" | No, kept separate (FR-011); awaiting the stakeholders' confirmation of the reworded question |
| Open question "Is AI pre-populate in scope before the MCP server exists?" | The MCP server exists (spec 021, 037); pre-fill is still a follow-up (FU-1) |

## Clarifications

### Session 2026-12-02 (specify → clarify, no human in the loop; stakeholder answers relayed by George)

- Q: At which level does the schema live? → A: The engine. One schema per engine; cores (books) and core versions have
  none of their own. (Stakeholders, verbatim answer above.)
- Q: How do the existing per-app schemas map to engines? → A: Each existing app keeps its id, schema versions,
  activations, documents and public URLs. A nullable `engineSlug` on the app links it to one engine; an engine has at
  most one app. Existing apps start unlinked (`engineSlug: null`); an admin links each once (`PATCH /api/apps/{id}`).
  Nothing is linked automatically: app names ("Feed The Monster") and engine slugs (`ftm`) do not reliably match, and a
  wrong link would show an engine the wrong schema. The fixtures stay unlinked too, so a seeded database still rolls
  back without `--allow-data-loss` (the down's guard).
- Q: Can a link change? → A: Yes. An admin can move an app to another (free) engine or unlink it (`engineSlug: null`);
  the schemas and documents do not move or change. Deleting an app frees its engine. Engines cannot be deleted
  (no route), so a link never points at a missing engine through this API.
- Q: Which engines can be linked? → A: Initialized engines only (the ones `GET /api/engines` lists). A reserved but
  never uploaded slug is "unknown engine".
- Q: What does reading an engine's schema answer when no app is linked, or the linked app has no schema yet? → A: 200
  with `app: null, schema: null`, or `app: {…}, schema: null`: "not registered yet" is a normal state of an engine, not
  an error. An unknown engine is 404, as on `GET /api/engines/{slug}`.
- Q: Who may link, who may read? → A: Linking is an app change: admins only, as every app and schema change today.
  Reading is any signed-in role, as every engine read.
- Q: AI pre-fill? → A: Out of this card (FU-1). The stakeholders left it open; today a content write is served to the
  game at once (spec 017, CLT-226), so "landing as a draft" needs a draft state that content versions do not have. That
  is a product change of its own, not small and safe. AI clients can already read the schema and write documents through
  the MCP tools (spec 037) with the same validation as a human save.
- Q: New reference kinds (sentence, syllable, UI text/audio)? → A: Out of this card (FU-2). Each new kind needs a public
  projection with a credential-free audio URL (there is no public sentence or syllable audio route today), the library's
  delete guard for referenced items (sentences and syllables can be deleted while in use today) and staleness
  fingerprints; "UI audio" is not a library asset type at all. That is its own slice across the library, phonics and
  apps features.
- Q: Requirements generated from the schema? → A: No. Requirements stay the engine's own versioned list (spec 030);
  this feature does not read or change them. Recorded as awaiting the stakeholders' confirmation of the reworded
  question; nothing here needs to change if the answer is "keep them separate".
- Q: "On upload" registration (a `content-schema.json` in the engine ZIP)? → A: Follow-up (FU-3). Uploads are open to
  contributors, while saving a schema version is admin-only today; reading a schema from a ZIP needs that decision.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An admin ties a game's schema to its engine (Priority: P1)

An admin opens the schema app "Feed The Monster" and links it to the engine `ftm`. From then on the CMS knows that
FTM's gameplay data schema is that app's active schema version.

**Why this priority**: It is the engine-level model the stakeholders asked for and what F8, F7 and F28 build on.

**Independent Test**: Link an app to an engine through the API and read the app back: it carries `engineSlug`.

**Acceptance Scenarios**:

1. **Given** an unlinked app and the initialized engine `ftm` with no app, **When** an admin patches the app with
   `{ "engineSlug": "ftm" }`, **Then** 200 and the app (detail and list) shows `"engineSlug": "ftm"`; its schema
   versions, active revision and documents are unchanged.
2. **Given** an admin, **When** they create an app with `{ name, url, engineSlug: "ftm" }` (with or without a
   definition), **Then** 201 and the app is linked.
3. **Given** `ftm` is linked to app A, **When** an admin links app B to `ftm` (create or patch), **Then** 409
   `ENGINE_ALREADY_LINKED` naming the engine and app A, and nothing changes.
4. **Given** an engine slug that is unknown, or reserved but never uploaded, **When** an admin links an app to it,
   **Then** 400 `VALIDATION_ERROR` on `engineSlug` ("Unknown engine"), and nothing changes.
5. **Given** a linked app, **When** an admin patches it with `{ "engineSlug": null }`, **Then** 200, `engineSlug: null`,
   and the engine is free for another app. Patching it with another free engine moves the link.
6. **Given** a linked app without contents, **When** an admin deletes it, **Then** the engine is free.
7. **Given** an editor or a contributor, **When** they send a patch with `engineSlug`, **Then** 403, as for any app
   change.
8. **Given** an existing app that was never linked, **When** anyone reads it, **Then** it shows `"engineSlug": null`.

### User Story 2 - Anyone signed in reads an engine's gameplay data schema (Priority: P1)

The web app's Game library and later the structure editor ask "what is `ftm`'s gameplay data schema?" by engine, not
by app id.

**Why this priority**: The engine-level read is what clients of F8, F7 and F28 call; without it the link is invisible.

**Independent Test**: after linking the seeded FTM app to `ftm`, `GET /api/engines/ftm/schema` returns the FTM app and its active schema
version.

**Acceptance Scenarios**:

1. **Given** `ftm` is linked to an app with an active schema version, **When** any signed-in role GETs
   `/api/engines/ftm/schema`, **Then** 200 with `engineSlug`, `app` (`id`, `name`, `schemaStatus`,
   `latestSchemaRevision`) and `schema`: the active schema version exactly as `GET /api/apps/{id}/schema` returns it
   (revision, definition, compiled authoring schema, public schema, warnings).
2. **Given** an engine with no linked app, **When** it is read, **Then** 200 with `app: null, schema: null`.
3. **Given** an engine linked to an app with no schema version yet, **When** it is read, **Then** 200 with the app
   (`schemaStatus: needs-import`) and `schema: null`.
4. **Given** an unknown engine, **When** it is read, **Then** 404 `NOT_FOUND`. A caller without credentials gets 401.
5. **Given** the admin activates another schema version of the linked app, **When** the engine is read, **Then** it
   shows the newly active version.

### User Story 3 - AI clients see which engine a schema app belongs to (Priority: P2)

An AI client using the MCP tools (spec 037) lists the schema apps and finds the one for `ftm` before reading its schema
or writing documents.

**Why this priority**: Small, and it lets AI-assisted authoring (and FU-1 later) work per engine; not needed by the web
app.

**Independent Test**: `apps_list` over MCP returns each app with `engineSlug`.

**Acceptance Scenarios**:

1. **Given** the FTM app linked to `ftm`, **When** an MCP client calls `apps_list`, **Then** each app carries `engineSlug` (a slug or
   null), and the tool's description says what it means.

### Edge Cases

- Two admins link two apps to the same engine at once: exactly one wins; the other gets 409 `ENGINE_ALREADY_LINKED`
  (the database's unique constraint decides).
- Re-linking an app to the engine it already has is a no-op 200 (not a conflict with itself).
- A patch with `engineSlug` and other fields (`name`, `url`) where one is refused (taken name, linked engine, unknown
  engine) changes nothing.
- The deprecated `PATCH` with `schema` plus `engineSlug`: the link is checked (engine known and free) before the
  schema is imported, as the name is today, so a refused link saves no version. Only a racing link between that check
  and the write can still be refused after the import; the import then stands, as a racing rename does today.
- The previous image (expand/contract) never reads or writes `engine_slug`; apps it creates are unlinked, and its app
  delete removes the row and with it the link.
- An engine slug in a body is trimmed; an empty string is refused (400), `null` unlinks (patch only).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: An app has `engineSlug`: an initialized engine's slug, or null. Every app response (list, detail, create,
  patch, the MCP `apps_list`) includes it.
- **FR-002**: An engine has at most one app: a link to an engine that another app has is refused with 409
  `ENGINE_ALREADY_LINKED` (`details: { engineSlug, appId, appName }`), checked atomically with the write.
- **FR-003**: `POST /api/apps` accepts an optional `engineSlug` (string); `PATCH /api/apps/{id}` accepts `engineSlug`
  (string or null; null unlinks). Admin only, as today.
- **FR-004**: An `engineSlug` that is not an initialized engine is refused with 400 `VALIDATION_ERROR` at
  `["engineSlug"]`, message `Unknown engine "<slug>"`. Malformed values (not a string, empty, over 64 characters) are 400.
- **FR-005**: A refused create or patch changes nothing (no app, no link, no schema version).
- **FR-006**: `GET /api/engines/{slug}/schema` (any signed-in role) answers
  `{ engineSlug, app: { id, name, schemaStatus, schemaRevision, latestSchemaRevision } | null, schema: SchemaVersion | null }`,
  where `schema` is the linked app's active schema version as `GET /api/apps/{id}/schema` returns it. 404 for an
  unknown engine.
- **FR-007**: The engines feature reads the schema through a port wired in `src/app.ts`; it does not import apps
  internals.
- **FR-008**: The link is stored as a nullable `apps.engine_slug` column with a unique constraint, added by a migration
  with a guarded down. No existing row is changed.
- **FR-009**: Existing routes, their responses (apart from the added `engineSlug` field), the public document endpoint
  and the start-up sync behave as before.
- **FR-010**: Content validation on save is unchanged.
- **FR-011**: Game asset requirements (spec 030) are not read, generated or changed by this feature.
- **FR-012**: `docs/openapi.yaml` documents the new field, the new body fields, the new route (security and roles), the
  409 and its code; `docs/mcp-tools.md` and the README say what the link means.

### Key Entities

- **Schema app** (existing): a game's gameplay data schemas and documents; gains `engineSlug`.
- **Engine** (existing): a game engine (`ftm`, `crwp`); its gameplay data schema is the active version of its linked app.
- **Engine schema** (read model): `{ engineSlug, app, schema }`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An admin links an existing app to its engine with one request, and `GET /api/engines/{slug}/schema` shows
  its active schema at once.
- **SC-002**: No existing apps, schema or content scenario changes its expected outcome (apart from the added field).
- **SC-003**: No engine can show two apps' schemas: a second link to the same engine is always refused.
- **SC-004**: The migration rolls back without data loss while no app is linked, and needs `--allow-data-loss` once one
  is.

## Assumptions

- Engines are never deleted through the API (no route exists), so the link needs no engine-side delete guard.
- A schema app is not a Manifest v2 language app (`ftm::spanish`); Miguel's glossary note stands.
- The web app adds the link to its app settings and shows the engine schema in the Game library in its own card.

## Follow-ups (recorded, not built)

- **FU-1 AI pre-fill**: an MCP tool that fills a document from library assets as a *draft*. Needs a draft state for
  content versions (today every write is served at once) — a product decision.
- **FU-2 New reference kinds** (sentence, syllable; "UI audio" once it is a library type): public projections with
  credential-free audio routes, the library's delete guard and usages for referenced sentences and syllables, and the
  builder's picker in the web app.
- **FU-3 Schema on upload**: read `content-schema.json` from an engine ZIP as a new inactive version of the linked app;
  needs a decision on contributors (who upload) versus admins (who save schemas).
- **FU-4 Contract step**: once every production app is linked, make `engineSlug` required for new apps, and serve
  engine-keyed routes for the web app's structure editor (F8).
- **Requirements**: if the stakeholders answer the reworded question with "generate them from the schema", a later card
  pre-fills a requirements list from the schema's reference fields (Miguel's audit suggestion).
