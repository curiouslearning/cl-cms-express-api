# Feature Specification: Read the schema from an uploaded game

**Feature Branch**: `119-schema-from-upload` (from `origin/develop` at `f18990d`)

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Read the schema from an uploaded game (roadmap F9, Git Issue #119, parent #53). Engine
ZIP uploads may carry content-schema.json; the API reads it with size limits, path checks and strict validation and
stores it as a schema proposal for the engine's linked schema app; an admin saves it (no upload saves a schema
directly)."

**Issue**: [#119](https://github.com/curiouslearning/cl-cms-express-api/issues/119) in
curiouslearning/cl-cms-express-api ("API: schema on upload", a part of F9 #53). Roadmap: CMS Product Features, Staged
plan, Stage 2, F9 (finish schema-driven authoring). The folder takes the issue's number (`specs/119-*` was free on
`develop`). This folder covers the API part; the web part (the upload's notice and the proposal on the app's schema
screen) is `specs/119-*` in `cl-cms-react-app`.

**Requirements touched**: R-23 (a schema file in an uploaded engine ZIP becomes a proposal waiting for an admin), R-18
(the upload's answer says what became of it). No new id.

## Overview

A game developer already publishes the game's JSON Schema as `content-schema.json` next to the game's web URL, and an
admin imports it by hand (DEVSPEC 19.3, developer spec 9.1). Engine ZIPs already carry `asset-requirements.json`,
which an upload reads and keeps as a requirements version waiting for an admin (DEVSPEC 16.2). This change does the
same for the schema: an engine ZIP may carry `content-schema.json`; the upload reads it, converts it as the import does,
and keeps it as the **proposal** of the schema app linked to the engine. An upload never saves a schema version: an admin
opens the proposal, saves it as a version (through the existing save) and the proposal is dismissed.

| Area | Change |
|---|---|
| Upload | Engine uploads read `content-schema.json` (ZIP root or one folder down) before extraction; the answer gains `schema`, a notice like `requirements` |
| Reading | Strict: one entry, at most 5 MB unpacked, CRC32-checked, UTF-8, no U+0000, a JSON object; converted and checked like `POST /schema/import`; refused when the conversion or the check fails |
| Proposal | One per app: the newest upload's replaces the one before; nothing when it equals the app's latest version |
| Routes | `GET /api/apps/:id/schema/proposal` (any role), `DELETE /api/apps/:id/schema/proposal` (admin) |
| Save | Unchanged: the admin saves the proposal's definition through `POST /api/apps/:id/schema/versions` |

## Clarifications

### Session 2026-12-21 (agent, from the issue, the living documents and the code; no human questions were needed)

- Q: Who may cause a proposal, and who saves it? → A: The issue's decision (19 Dec 2026): anyone who may upload an engine
  ZIP (contributors included) causes a proposal; only an admin saves a schema version, through the existing save route.
  No upload, token or role other than admin writes a schema version.
- Q: Which file, and where in the ZIP? → A: `content-schema.json`, the name the developer spec already gives the schema
  next to the game's URL, at the ZIP root or one folder down, as `asset-requirements.json` (the shallowest wins; two at
  the same shallowest depth are refused as ambiguous).
- Q: Which uploads read it? → A: Engine uploads only. A schema app is linked to an engine (R-22); book and language packs
  have no schema of their own. Their answer's `schema` is null, as a replay's.
- Q: What if the engine has no linked app? → A: Nothing is stored; the notice is `{ outcome: 'unlinked' }`. A proposal
  belongs to an app, and creating or linking apps stays an admin action. The admin can link an app and upload again.
- Q: Limits? → A: 5 MB unpacked, the same as an imported schema (`/api/apps` body limit, the app-URL fetch limit and the
  developer spec's "at most 5 MB"). The size the ZIP declares is checked before any byte is read; the bytes read are
  counted and capped too, and checked against the entry's CRC32. An encrypted or symlink entry is refused.
- Q: What counts as invalid? → A: Not UTF-8 (a leading BOM is allowed and dropped), not JSON, not a JSON object, any
  U+0000 in a string or key (Git Issue #149's rule), an import that refuses the schema, or a converted definition whose
  check has errors. All are `{ outcome: 'invalid', message }` and nothing is stored. Warnings are kept with the proposal.
- Q: Does an invalid file fail the upload? → A: No, as the requirements file: the upload succeeds and the notice says
  why. A ZIP that cannot be read at all still fails the upload through the extraction, as today.
- Q: One proposal per app, or a history? → A: One per app: the newest upload's replaces the one before (an admin wants the
  game's current schema). A file whose definition equals the app's latest schema version stores nothing and is
  `{ outcome: 'unchanged', appId, revision }`; an existing proposal is then left as it is.
- Q: What does reading a proposal answer? → A: What `POST /schema/import` answers (definition, `ok`, errors, warnings,
  compiled and public schemas, `versionSuggestion` against the latest version, `source: 'import-upload'`,
  `sourceUrl: null`), plus `appId`, `contentItemId`, `engineSlug`, `uploadedBy` and `createdAt`. The check is run when
  it is read, so the suggestion follows versions saved since. Any role may read it, as other schema reads; 404 when the
  app is unknown or has no proposal.
- Q: How is a proposal saved and cleared? → A: The admin saves its definition with the existing
  `POST /schema/versions` (`importedFrom: { source: 'import-upload' }`), editing it first if needed (for example a
  version string that is not greater), then dismisses it with `DELETE /schema/proposal` (admin, 204; 404 when there is
  none). The two are separate calls; a proposal left after a save is harmless (reading it shows `versionSuggestion`
  `none` when it equals the latest). No new version source.
- Q: Deleting an app? → A: Its proposal is deleted with it.
- Q: MCP? → A: No tool in this change. Uploads are REST only (DEVSPEC 16.2), and an admin's save already has its tool
  (`apps_save_schema_version`). A proposal tool can come later if an AI client needs it.
- Q: Content copy (R-50)? → A: Proposals are upload bookkeeping, left behind like upload claims.
- Q: Migration? → A: One new table, `app_schema_proposals` (expand only), with a guarded down.

### Analyze answers (2026-12-21)

- Q: The notice type lives in `content-items` (the upload's answer) and is produced by `apps`. → A: As the requirements
  notice: `content-items` declares `SchemaNotice` and the port `readSchema`; `src/app.ts` wires it to the apps module's
  `openPackage`; neither feature imports the other.
- Q: The proposal row records the content item id, but the id is generated after the requirements read. → A: The id is
  generated before the package reads and passed to them (`PackageUpload.itemId`); nothing else changes order.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An engine upload proposes its schema (Priority: P1)

A contributor uploads a new engine ZIP whose root holds `content-schema.json`. The engine is linked to a schema app. The
upload succeeds and its answer says the schema was proposed for that app; the app's schema versions are unchanged.

**Why this priority**: it is the issue's goal: the schema travels with the game.

**Independent Test**: upload an engine ZIP with a schema file for a linked engine; the answer's `schema` is `proposed`
and `GET /api/apps/:id/schema/proposal` returns the converted definition.

**Acceptance Scenarios**:

1. **Given** engine `ftm` linked to an app, **When** a contributor uploads an engine ZIP with a valid
   `content-schema.json`, **Then** the answer is 201 with `schema: { outcome: 'proposed', appId }` and the app's
   versions are unchanged.
2. **Given** that proposal, **When** anyone signed in reads `GET /api/apps/:id/schema/proposal`, **Then** 200 with the
   definition, the check, `contentItemId` of the upload, `uploadedBy` and `source: 'import-upload'`.
3. **Given** a proposal, **When** another engine upload proposes a different schema, **Then** the proposal is the new
   one.
4. **Given** the file equals the app's latest version, **When** the engine is uploaded, **Then**
   `schema: { outcome: 'unchanged', appId, revision }` and no proposal is stored.
5. **Given** an engine without a linked app, **When** it is uploaded with a schema file, **Then**
   `schema: { outcome: 'unlinked' }` and nothing is stored.
6. **Given** an engine ZIP without a schema file, **Then** `schema: { outcome: 'none' }`; a book or language upload, or a
   replay, answers `schema: null`.

### User Story 2 - Untrusted files are refused safely (Priority: P1)

An uploaded ZIP is untrusted. A schema file that is too large, not JSON, holds U+0000, or cannot be converted is refused
without failing the upload and without storing anything.

**Independent Test**: upload engine ZIPs with each bad file; each answer is 201 with `schema.outcome` `invalid` and a
message; no proposal exists.

**Acceptance Scenarios**:

1. **Given** a schema file that declares more than 5 MB unpacked, **Then** `invalid` (too large), and its bytes are not
   read.
2. **Given** a file that is not UTF-8, not JSON, not an object, or holds U+0000 in a string or a key, **Then** `invalid`
   with the reason.
3. **Given** a schema the import refuses, or whose converted definition has check errors, **Then** `invalid` with the
   first reason.
4. **Given** two schema files at the same shallowest depth, or one deeper than one folder only, **Then** `invalid`
   (ambiguous) or `none` (too deep) respectively.
5. **Given** an encrypted or symlink schema entry, **Then** `invalid`.

### User Story 3 - An admin dismisses a proposal (Priority: P2)

After saving the proposal's definition as a version (existing route), an admin dismisses the proposal.

**Acceptance Scenarios**:

1. **Given** a proposal, **When** an admin sends `DELETE /api/apps/:id/schema/proposal`, **Then** 204 and a read is 404.
2. **Given** an editor or contributor, **Then** 403; **Given** no proposal, **Then** 404.
3. **Given** an app with a proposal, **When** the app is deleted, **Then** the proposal is gone.

### Edge Cases

- A schema file deeper than one folder is not looked for (`none`), as the requirements file.
- The engine's link changes between the read and the save step: the app linked at the save step gets the proposal
  (read after the row insert).
- Saving the proposal fails (store error): `{ outcome: 'error', message }`, logged; the upload stands.
- A replay of the same Idempotency-Key answers `schema: null` and reads nothing.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: An engine upload MUST look for `content-schema.json` at the ZIP root or one folder down, before extraction.
- **FR-002**: Reading MUST refuse a file declared or found larger than 5 MB unpacked, an encrypted or symlink entry, a
  CRC32 mismatch, invalid UTF-8, invalid JSON, a non-object root and any U+0000, and MUST NOT execute or interpret
  anything in the ZIP beyond parsing that one file as JSON.
- **FR-003**: The file MUST be converted with the existing JSON Schema import and checked with the existing definition
  check against the app's latest version; a refused import or a check with errors is `invalid`.
- **FR-004**: A valid file MUST be stored as the proposal of the app linked to the engine at the save step, replacing any
  earlier proposal, unless its definition equals the latest version's (`unchanged`); with no linked app, `unlinked`.
- **FR-005**: No upload MUST ever write a schema version or activate one.
- **FR-006**: The upload's answer MUST carry `schema`: `none`, `proposed` (`appId`), `unchanged` (`appId`, `revision`),
  `unlinked`, `invalid` or `error` (`message`); null for book and language packs and for replays. It never fails the
  upload.
- **FR-007**: `GET /api/apps/:id/schema/proposal` (any role) MUST answer the proposal as an import result with its
  provenance; 404 for an unknown app or no proposal; 400 for a malformed id.
- **FR-008**: `DELETE /api/apps/:id/schema/proposal` MUST be admin-only (403 otherwise), 204 on success, 404 when there is
  none.
- **FR-009**: Deleting an app MUST delete its proposal.
- **FR-010**: `docs/openapi.yaml` MUST document both routes and the `schema` notice; the content copy MUST leave the new
  table behind.

### Key Entities

- **Schema proposal**: one per app: app id, the upload's content item id, engine slug, the converted definition and its
  import warnings, who uploaded it, when.

## Success Criteria *(mandatory)*

- **SC-001**: An engine upload with a valid schema file results in exactly one proposal for its linked app and zero new
  schema versions.
- **SC-002**: Every malformed or oversized schema file tested is refused with a message and stores nothing, and no
  upload fails because of its schema file.
- **SC-003**: An admin can go from an uploaded game to a saved schema version without fetching the schema from a URL.

## Assumptions

- The web app shows the notice and the proposal (its own spec); this folder only serves them.
- A proposal is small (at most 5 MB of JSON) and one per app, so storage is not a concern.
