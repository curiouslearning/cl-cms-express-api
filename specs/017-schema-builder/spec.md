# Feature Specification: CMS schema builder

**Feature Branch**: `017-schema-builder` (from `016-migration-rollback` @ `696ded9`)
**Created**: 2026-10-22
**Status**: Specified, planned and tasked; **implementation waits for 016-migration-rollback to be merged** (its
migration must ship with a down file under the 016 rules)
**Input**: Today an app's content schema is fetched from `<appUrl>/content-schema.json` (spec 010, contract v2 §4).
That fetch is replaced by schemas the CMS owns and admins design in a schema builder. The schema renders as the form
for authoring that app's content. Grapheme and word references in content resolve to full JSON objects when the
content is saved, and the public content endpoint serves the resolved document.

Amended 2026-10-22 (second session): the user answered Q1–Q6 (Clarifications, session 2). Sound references, the
suggested schema version with its breaking-change list, and the confirmed assumptions are folded in below.

Binding product decisions (from the user, 2026-10-22) are numbered **D1–D9** and cited below. Defaults the user asked
to be flagged as assumptions are under **Assumptions** (A1–A4). The answers to the open questions Q1–Q6 are binding
too (Clarifications, session 2); defaults the user confirmed stay flagged as assumptions (A2, A9, A11).

## Clarifications

### Session 2026-10-22

Ambiguities found by the clarify scan and settled from D1–D9 and the existing behaviour (no user question needed):

- Q: Does the root object count as a level? → A: Yes, the root is depth 1. With D6's limit of 8 this keeps FTM 2.1.0
  (deepest container at 7) saveable; counting from 0 would also fit, but 1 matches "levels" as an editor sees them.
- Q: Do maps and unions count? → A: A map is an object level (it renders as a group of fields); a union is a primitive
  leaf and does not count.
- Q: Does a reference count as levels? → A: No. A reference is a leaf in the authoring form (one picker); the depth
  guard is about the form (D6). The public object it resolves to is not counted.
- Q: Does a named definition used in several places count once? → A: Depth is measured where it is used (expanded per
  use), so the same definition can be deep in one place and shallow in another; warnings name the use path and the
  definition location.
- Q: Is a content PATCH that only renames it a "re-save"? → A: Yes, as today (spec 010): every PATCH re-validates
  against the app's current version and stamps it, so it also re-pins the version and re-resolves the references.
- Q: Re-resolve: does it re-validate against the current version? → A: No. Re-resolve refreshes only the resolved
  snapshot of the authoring document as saved, against its pinned version; moving to a newer version is a re-save (A1).
- Q: Can a reference be a map key or an enum value? → A: No; references are field values only (D3 lists them as a field
  type).
- Q: Does the public schema carry the CMS annotations? → A: No. The public schema (for the app/game) keeps
  `x-schema-version` and drops every `x-cms-*` keyword; the authoring schema (for the CMS form) keeps them.

### Session 2026-10-22 (2): the user's answers to Q1–Q6

- Q1: How does FTM's prompt get exactly one recording? → A: A third reference kind, **sound**: one grapheme sound,
  stored as `{ "type": "sound", "id" }`; resolved to the public sound object plus its grapheme (`{ id, text }`). Same
  rules as the other kinds: exists, language (through its grapheme), usage tracking, delete guard (deleting a
  referenced sound or its grapheme → 409 `REFERENCED`), outdated detection. A reference field's `to` may combine any
  kinds. FTM's `PromptAudio` becomes a sound reference in 3.0.0.
- Q2: Deleting a referenced item's audio or image? → A: Allowed; the content is flagged outdated (`changed`). Kept as
  assumption A9.
- Q3: Bulk re-resolve? → A: No; re-resolve stays per content. A bulk action is a possible follow-up, not in this
  feature.
- Q4: Who sets `x-schema-version`? → A: The admin sets it; the CMS **suggests** it. The check endpoint and the save
  response return a suggested next version (major when the change is breaking for existing content, minor when
  additive, patch when only annotations change) with the list of breaking changes found; "breaking" is defined in the
  contract (§3.4). Duplicates stay refused (`SCHEMA_VERSION_TAKEN`). The version must be greater than the current one;
  what happens otherwise was left to this spec: **refused** (409 `SCHEMA_VERSION_NOT_GREATER`), assumption A11.
- Q5: Legacy apps whose schema cannot be imported? → A: Legacy mode as proposed: `needs-import`; start-up never fails.
- Q6: Who designs FTM 3.0.0? → A: ftm-dev designs it against the contract; an admin then imports or builds it in the
  builder. Nothing to build in the API beyond the contract.

### Session 2026-10-22 (3): ftm-cms built 3.0.0 against the contract and found two defects

- Q: What exactly is the JSON Schema of the public `cms-*` definitions? → A: Pinned in contract §5.3, adopting ftm-cms's
  generated definitions (`scripts/content-schema-public.js`, `CMS_DEFS`): every projection key required; nested objects
  open; `audioUrl`, `imageUrl`, `phoneme.ipa` string-or-null; ids with the UUID pattern; appended after the app's own
  definitions in the order grapheme, word, sound, grapheme-sound. The compiled key order is fixed (contract §5.1) so
  the API's output and ftm-cms's file can be compared byte for byte, and a test does so.
- Q: What does the public endpoint serve when the snapshot is stale or missing? → A: Never an unresolved reference.
  The last resolved snapshot whenever one exists, stale or not (the flags tell editors; published content changes only
  on an editor action); the authoring document only when the content has no references; and 409
  `CONTENT_NOT_RESOLVED` when it has references but no snapshot at all (possible only after the previous release
  created or edited it during a rollback window). This replaces the earlier "serve the authoring document when stale".
- Q: Is exposing `X-Content-Schema-Version` to scripts optional? → A: No: `Access-Control-Expose-Headers` must list it;
  ftm-cms's CORS-enforced end-to-end test shows the game cannot read it otherwise.
- Q: Which local URL does the seeded FTM app use? → A: `http://localhost:5720/`. The user moved ftm-cms to ports
  5720–5729 and the CMS to 5710–5719; 8080 and 4200 are off-limits in fixtures, seeds, tests and docs.

## User Scenarios & Testing *(mandatory)*

### US1 - An admin designs an app's schema in the builder (P1)

The builder edits a CMS-native field tree (the **definition**). Saving it creates an immutable, numbered version; the
CMS compiles it to JSON Schema 2020-12 for validation and for the content form (D2).

1. **Given** an app and an admin, **When** the admin saves a definition with fields of every supported type (string,
   integer, number, boolean, enum, closed object, array, map with optional named keys, primitive union, reusable named
   definition, reference to a grapheme, word or sound or any combination) and every supported constraint (required, default, minimum/maximum,
   minLength/maxLength, minItems/maxItems, pattern, title, description), **Then** a new version is stored with the
   next revision number, the definition, its compiled authoring schema and its compiled public schema, and the response
   lists the guardrail warnings (US3).
2. **Given** property names with spaces and any casing (`"Select your player"`, `RightToLeft`, `title`), **Then** they
   are kept exactly as written in the compiled schema and in content documents (wire format).
3. **Given** a definition, **When** the admin asks the CMS to check it without saving, **Then** the CMS answers with the
   compiled schemas, the errors that would refuse a save and the warnings, and stores nothing.
4. **Given** a saved version, **Then** it never changes; every later save is a new version. An admin can list an app's
   versions and read any of them (definition, compiled schemas, warnings, who saved it and when).
5. **Given** two admins editing the same app, **When** the second saves a definition based on a revision that is no
   longer the current one, **Then** the save is refused as a conflict, naming the current revision.
6. **Given** the top-level schema version (`x-schema-version`) of a new definition equals that of an earlier version
   of the app while the definition differs, **Then** the save is refused (`SCHEMA_VERSION_TAKEN`); **given** it is not
   greater than the current version's, **Then** the save is refused (`SCHEMA_VERSION_NOT_GREATER`, A11).
7. **Given** a definition compared with the app's current version, **When** the admin checks or saves it, **Then** the
   response suggests the next schema version: the next major when a change is breaking for existing content, the next
   minor when changes are only additive, the next patch when only annotations changed (titles, descriptions, defaults,
   picker hints, field order), the current version when nothing changed, and `1.0.0` when the app has no version; it
   lists every breaking and additive change found with its path (Q4).
8. **Given** the admin saves with a version that understates the change (for example a minor bump for a breaking
   change), **Then** the save is accepted with the warning `SCHEMA_VERSION_UNDERSTATES_CHANGE` (A11).
9. **Given** a non-admin (editor, contributor), **When** they try to save, check or import, **Then** they are refused;
   any signed-in user can read schemas and versions (D9).

### US2 - An existing JSON Schema is imported once and becomes the definition (P1)

1. **Given** a JSON Schema 2020-12 document, uploaded by an admin or fetched once from the app URL on the admin's
   request, **When** it is imported, **Then** the CMS converts it to a definition, shows it with the warnings and any
   constructs kept as-is, and the admin saves it as a version. From then on the CMS owns it; nothing is fetched again
   (D1).
2. **Given** `src/features/apps/fixtures/ftm-content-schema.json` (FTM 2.1.0), **When** it is imported and compiled
   back, **Then** the compiled schema accepts and refuses exactly the same documents as the original (D5), the import
   needs no construct kept as-is, and the `x-cms-source` hints survive.
3. **Given** a schema with constructs the builder does not model (for example `oneOf`, `patternProperties`,
   `uniqueItems`, `format`), **Then** the smallest enclosing field is kept as an **as-is fragment**: compiled verbatim,
   shown read-only in the builder, listed in the import warnings (D5).
4. **Given** pure annotations the builder does not model (`examples`, `$comment`, `deprecated`, `readOnly`,
   `writeOnly`, an unknown `x-cms-source` value, a top-level `$id`), **Then** they are dropped and each is listed as a
   warning (they never change which documents are valid).
5. **Given** a schema in another dialect (`$schema` other than 2020-12), or one that does not compile, **Then** the import
   is refused with the reason.
6. **Given** an app created before this feature (FTM 2.1.0 on every database), **When** the new release starts,
   **Then** the app's stored schema is imported as its version 1 without anyone acting, and its contents are pinned to
   that version (D1).

### US3 - Depth guardrails keep forms usable (P1)

Nesting depth counts object, map and array levels; the root object is depth 1, and a reference to a named definition
counts the levels of what it refers to (D6).

1. **Given** a definition whose deepest container is at depth 4 or more, **Then** every save, check and import
   response carries a `NESTING_DEEP` warning per container at depth ≥ 4.
2. **Given** a list of objects nested inside another list of objects, **Then** the inner list carries the stronger
   `NESTED_OBJECT_LISTS` warning (the content form renders it slowly).
3. **Given** a definition with a container at depth 9 or more, **Then** saving is refused with 422 naming each too-deep
   path; check and import report the same as errors.
4. **Given** named definitions that refer to each other in a cycle, **Then** saving is refused (the depth would be
   unbounded).
5. **Given** the FTM 2.1.0 import, **Then** its deepest container is at depth 7 (root → `Levels` → level → `Puzzles` →
   puzzle → `targetstones`/`foilstones` → stone): it saves, with the warnings, and the frontend shows the same list
   because it comes from the server.

### US4 - Editors author content with the form, and references resolve on save (P1)

1. **Given** an app with a current version, **Then** the content form is rendered from that version's compiled
   authoring schema (the frontend keeps rjsf and Ajv; D2), and reference fields are marked so the frontend shows its
   grapheme, word and sound pickers.
2. **Given** a reference field, **Then** the authoring document stores the reference as its type and id; free text is
   refused for reference fields (D7). Plain string fields stay free, including strings with a picker hint (`pickFrom`,
   the imported `x-cms-source`).
3. **Given** an editor saves content (create, or any update), **Then** the document is validated against the app's
   current version; each reference must exist and belong to the content's language; the CMS stores the authoring
   document, pins the content to that version, records every reference, and stores a **resolved document** in which
   every reference is replaced by the full public grapheme, word or sound object (D7, Q1).
4. **Given** a reference to a grapheme, word or sound that does not exist, or that belongs to another language (a
   sound's language is its grapheme's), **Then** the save is refused with 422 naming the path of each bad reference.
5. **Given** a content, **When** anyone fetches it from the public endpoint, **Then** they receive the resolved document
   (never a `{ type, id }` reference: see US5.5);
   grapheme, word and sound objects carry only the public projection (contract §6), with absolute public audio URLs per
   sound and per word and a public image URL when the grapheme has an image; a sound object names its grapheme
   (`{ id, text }`).
6. **Given** a content's language is changed, **Then** its references are checked against the new language.

### US5 - Stale references and stale schemas are flagged, never silently changed (P2)

1. **Given** a saved content, **When** a grapheme, its sounds or phonemes, a sound, or a word it references changes in a way
   that changes its public projection, **Then** the public document does not change, and the content is flagged
   "references outdated" with the paths and reasons (D8).
2. **Given** an outdated content, **When** an editor asks to re-resolve it, **Then** its resolved document is rebuilt
   from the current graphemes and words (the authoring document and the pinned version are unchanged), and the flag
   clears. Re-resolve is per content (a bulk action is a possible follow-up, Q3).
3. **Given** the app has a newer version than the one a content is pinned to, **Then** the content shows "schema
   outdated"; it stays valid against its pinned version until an editor re-saves it, which validates it against the
   current version (A1).
4. **Given** published content, **Then** it never changes without an editor action (D8).
5. **Given** a content whose snapshot is stale (any reason, including an edit by the previous release), **When** it is
   fetched publicly, **Then** the last resolved snapshot is served. **Given** a content with references and no snapshot
   at all, **Then** the public endpoint answers 409 `CONTENT_NOT_RESOLVED` and never returns the references; after an
   editor re-resolves it, the snapshot is served.

### US6 - Referenced phonics cannot be deleted, and usage is visible (P2)

1. **Given** a grapheme, sound or word that some content references, **When** an editor deletes it, **Then** the
   delete is refused with 409 naming how many contents use it (D8). Deleting a grapheme is also refused when one of its
   sounds is referenced, and deleting a sound when its grapheme is referenced (Q1).
2. **Given** a grapheme, sound or word, **Then** anyone signed in can list where it is used: app, content, language and
   the references inside each document (a grapheme's list includes references to its sounds).
3. **Given** a referenced item is no longer referenced (the content was re-saved without it, or deleted), **Then** it can
   be deleted again.
4. **Given** a referenced sound's or word's audio, or a referenced grapheme's image, **When** an editor deletes the
   file, **Then** it is allowed and the contents using it are flagged "references outdated" (`changed`) (A9, Q2).

### US7 - The old schema endpoints are retired expand/contract style (P2)

1. **Given** the old ways to set a schema (`POST /api/apps` with a JSON Schema or without one, `PATCH /api/apps/:id`
   with `schema`, `POST /api/apps/:id/schema/reload`), **Then** they keep working in this release, marked deprecated
   in the API description and with a `Deprecation` response header, and each one now goes through the import and
   creates a new version (so the CMS remains the owner) (D1).
2. **Given** the previous API release runs against the migrated database (image rollback), **Then** it keeps working:
   the app's `schema` and `schemaVersion` columns always hold the current version's compiled authoring schema, and
   contents keep their authoring document.
3. A later release (not this one) removes the deprecated endpoints, the app-URL fetch and `schemaFetchedAt`.

### Edge Cases

- A definition whose root is not an object or a map; an empty object (allowed: no fields).
- Duplicate keys in one object; an empty key; a key over 200 characters; a key with control characters.
- A named definition referring to a name that does not exist; an unused named definition (warning).
- `minimum` greater than `maximum` (or the length/items equivalents); a `default` that does not match its own field.
- An enum with no values or duplicate values; a union with fewer than two options or a non-primitive option.
- A pattern that does not compile, is longer than the limit, or is shaped like a catastrophic backtracking pattern (ReDoS).
- A reference field allowing no type; a reference field inside a union (not allowed: unions are primitive).
- A sound whose grapheme's text changes: references to the sound are flagged `changed` (the projection carries the
  grapheme's text).
- A save whose version is lower than or equal to the current one; a first version whose suggestion is `1.0.0` but the
  admin keeps an imported `2.1.0` (allowed: any valid version when there is no current one).
- A legacy schema whose version string is taken or not greater than the current version (written by the previous
  release): the app becomes `needs-import` with the reason (FR-016).
- An as-is fragment that does not compile or refers to a missing named definition.
- Content saved while an admin saves a new schema version: the content is pinned to the version it was validated with.
- A referenced grapheme deleted in a race with a content save (no foreign keys): the content is flagged with a
  `missing` reference; the public document keeps its snapshot.
- The previous release edits a content during an image rollback window: its stored resolved document no longer matches
  the authoring document; the public endpoint keeps serving that last snapshot and the content is flagged
  `snapshot-stale` until an editor re-resolves it. If the previous release created a content with references (or added
  references to one without any), there is no snapshot: the public endpoint answers 409 `CONTENT_NOT_RESOLVED`.
- A stored legacy schema that cannot be imported (too deep, a cycle, an unsafe pattern): the app stays on its legacy
  schema, reported as needing an import, and every other app still migrates.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (D1, D2): Each app has versioned schema definitions owned by the CMS. A version holds a revision number
  (1, 2, … per app), the top-level schema version string, the definition, the compiled authoring schema, the compiled
  public schema, its provenance (builder, import from upload, import from the app URL, legacy migration) and who saved
  it when. Versions are immutable.
- **FR-002** (D2, D3, D4): The definition format (contract §2) expresses the types of D3 and constraints of D4,
  property names of any form, and the top-level schema version; plus picker hints on strings and as-is fragments.
- **FR-003** (D2): Definitions compile deterministically to JSON Schema 2020-12 that the existing Ajv setup (strict,
  2020) compiles. Two forms: the **authoring schema** (validates authoring documents; references as `{type, id}`;
  rendered by the frontend) and the **public schema** (describes resolved documents; references as the public objects).
- **FR-004** (D1, D5): Import converts a JSON Schema 2020-12 document to a definition (contract §4), keeps unmodelled
  validation constructs as as-is fragments, drops pure annotations with warnings, and refuses other dialects and
  schemas that do not compile. Import from the app URL is a one-time, admin-initiated fetch with the existing fetch
  limits. Import never saves by itself; the admin saves the result.
- **FR-005** (D5): `compile(import(ftm-content-schema.json))` validates the same documents as the original, proven on a
  corpus of valid and invalid documents, and the import has no as-is fragment.
- **FR-006** (D6): Depth and nested-list analysis per contract §3: warnings at depth ≥ 4 and for lists of objects
  inside lists of objects; depth > 8 and definition cycles refused on save with 422; the same analysis answers save,
  check and import.
- **FR-007** (D4): Patterns must compile as JavaScript Unicode regular expressions, be at most 512 characters, and pass
  the ReDoS safety check (contract §3.3); otherwise 422.
- **FR-008** (D9, A1, Q4): Saving requires an admin; it is refused with 409 when the base revision is not current
  (`SCHEMA_REVISION_CONFLICT`), when the schema version string was used by an earlier version of the app
  (`SCHEMA_VERSION_TAKEN`), and when it is not greater than the current version by semantic-version precedence
  (`SCHEMA_VERSION_NOT_GREATER`, A11). Saving an identical definition with the current schema version creates nothing
  and returns the current version.
- **FR-008a** (Q4): Check, save and import responses carry a version suggestion computed by comparing the definition
  with the current version (contract §3.4): bump (`major` | `minor` | `patch` | `none` | `initial`), the suggested
  version, and the breaking and additive changes, each with a code and path. A saved version stores its suggestion.
- **FR-009** (D7): Content create and update validate the authoring document against the app's current version, then
  check every reference (exists, same language as the content; a sound through its grapheme), then store: the authoring document, the pinned version,
  the reference records, and the resolved document. Failures are 422 `CONTENT_INVALID` with an issue per path.
- **FR-010** (D7, D8): `GET /api/public/contents/:id`, unchanged in path, CORS and caching, never serves an unresolved
  reference: it serves the last resolved snapshot whenever one exists (stale or not), the authoring document only when
  the content has no references, and 409 `CONTENT_NOT_RESOLVED` when it has references but no snapshot (contract §6.6).
  200 responses carry `X-Content-Schema-Version`, which `Access-Control-Expose-Headers` must list.
- **FR-010a**: The public schema's reserved definitions are exactly the JSON of contract §5.3, appended after the app's
  definitions in the fixed order, and compiled schemas use the key order of contract §5.1.
- **FR-011** (D7, Q1): The public grapheme, word and sound projections are defined in contract §6: no notes or audit timestamps;
  absolute public audio URLs per sound and per word; a public image URL when the grapheme has an image, served by a new
  public route `GET /api/public/graphemes/:id/image` with the same treatment as the public audio routes.
- **FR-012** (D8): A content whose references' current public projections differ from the snapshot (or whose target is
  missing) is flagged `referencesOutdated`, with `outdatedReferences` on the full content; an editor can re-resolve it.
  Nothing else changes a stored resolved document.
- **FR-013** (D8, Q1): References are recorded per content (path, type, id, fingerprint of the projection). Deleting a
  referenced grapheme or word, a referenced sound, a sound of a referenced grapheme, or a grapheme with a referenced
  sound is refused with 409 `REFERENCED`. "Where used" endpoints list the usages of a grapheme (with its sounds), a
  sound and a word. Deleting a referenced item's audio or image is allowed and flags the contents (A9).
- **FR-014** (A1): A content is pinned to the version it was last validated against; `schemaOutdated` is true when the
  app's current version is newer. Re-saving validates against the current version.
- **FR-015** (D1, US7): The deprecated endpoints keep working through the import and versioning path and answer with
  `Deprecation: true`; the API description marks them `deprecated`.
- **FR-016** (D1, US2.6): At start-up, every app without a current version is imported from its stored schema as
  version 1 (provenance `legacy`), idempotently; its contents are pinned to it when their schema version string
  matches. An app whose stored schema cannot be imported stays legacy (validated as before) and reports
  `schemaStatus: "needs-import"` with the reasons (also when the legacy schema's version string is taken or not greater
  than the current one). Start-up never fails because of an app's schema (Q5).
- **FR-017** (expand/contract, 016): One expand migration adds the new tables and nullable columns, with a guarded down
  file; nothing is dropped, renamed or tightened. The app's `schema` and `schemaVersion` columns keep holding the
  current compiled authoring schema so the previous release keeps working.
- **FR-018**: Limits: a definition has at most 5,000 nodes and 200 named definitions; keys 1–200 characters; titles
  ≤ 200, descriptions ≤ 2,000 characters; at most 500 enum values; bodies within the existing 5 MB limit of `/api/apps`.

### Key Entities

- **Schema version**: app, revision, schema version string, definition, compiled authoring schema, compiled public
  schema, provenance, created at/by. The app points at its current one.
- **Definition**: the CMS-native field tree (contract §2): a root object or map, named definitions, nodes.
- **Content** (existing, extended): authoring document, pinned version, resolved document and when it was resolved.
- **Content reference**: content, path in the document, referenced type (`grapheme` | `word` | `sound`) and id,
  fingerprint of the projection it was resolved with.
- **Public grapheme / word / sound**: the projections served inside resolved documents (contract §6).
- **Version suggestion**: the bump, the suggested version and the breaking/additive changes between a definition and
  the app's current version (contract §3.4); stored with each saved version.

## Success Criteria *(mandatory)*

- **SC-001**: For the FTM 2.1.0 schema, every document of the round-trip corpus (at least 40 documents: the seeded
  starter, the full English document and targeted invalid variants of every constraint) gets the same valid/invalid
  verdict from the original and from `compile(import(original))`; the import has 0 as-is fragments.
- **SC-002**: A definition with a container at depth 9 is refused on save in 100% of cases; at depth 4–8 it saves and
  returns the same warnings as the check endpoint.
- **SC-003**: Every reference in a public content document is a full public object; no public document contains
  grapheme notes or audit timestamps.
- **SC-004**: Changing a referenced grapheme, sound, phoneme or word never changes a public document; it flags the
  content until an editor re-resolves it.
- **SC-005**: A referenced grapheme, sound or word cannot be deleted (409) in 100% of attempts through the API.
- **SC-008**: For every breaking-change kind of contract §3.4, a check of a definition containing only that change
  suggests the next major version and lists it; additive-only and annotation-only definitions suggest minor and patch.
- **SC-006**: The previous API release works against the migrated database: its app and content endpoints still answer
  (checked against the 016 expand/contract rules and the round-trip test).
- **SC-007**: cl-cms-app and ftm-cms can implement against `contracts/schema-builder-contract.md` alone.
- **SC-009**: The API's public schema for ftm-cms's 3.0.0 authoring schema equals ftm-cms's generated
  `content-schema-3.0.0.public.json` byte for byte, and its `cms-*` definitions equal contract §5.3 byte for byte.
- **SC-010**: No public content response ever contains a `{ type, id }` reference.

## Assumptions

Flagged defaults the user asked for (D9):

- **A1**: Each schema save creates an immutable version. Contents stay pinned to the version they were saved with and
  show "schema outdated" when the app has moved on; re-saving validates against the current version.
- **A2**: The top-level schema version string (`x-schema-version`) is set by the admin, must be a semantic version
  (`MAJOR.MINOR.PATCH`, optional pre-release) and is unique per app: it is the identifier the app (game) sees, so two
  different schemas never share it. The CMS suggests it (Q4).
- **A3**: Schemas are per app, not shared across apps.
- **A4**: Admins edit schemas; editors (and admins) author content; contributors read.

Other assumptions:

- **A5**: No server-side drafts: the builder keeps unsaved work client-side and uses the check endpoint for live
  errors and warnings. Every save is a version.
- **A6**: Import may be used again later (it produces a new version through a normal save); "once" means the CMS never
  re-fetches by itself.
- **A7**: The resolved document's absolute URLs use the public base at save time (`PUBLIC_API_BASE`, else the request's
  origin), like `publicUrl`. Fingerprints ignore the base, so a base change does not flag content as outdated.
- **A8**: Staleness is computed when contents are read (exact, no background job). Lists of an app's contents compute it
  in one pass per language.
- **A9**: Deleting a sound's audio or a grapheme's image is not a delete of a referenced item: it is allowed, and the
  contents using it become "references outdated" (`changed`; their snapshot's URL answers 404 until re-resolved).
  Confirmed by the user (Q2).
- **A10**: The previous release stays usable during a rollback window. Contents it edits keep serving their last
  snapshot (flagged `snapshot-stale`); contents it creates with references are not served (409) until re-resolved
  (Edge Cases).
- **A11** (Q4, recommended and flagged): a new version's schema version must be **greater** than the current one by
  semantic-version precedence; a lower or equal one is **refused** (409 `SCHEMA_VERSION_NOT_GREATER`, with the current
  and the suggested version). Why refuse rather than allow: the game and caches compare versions to detect new content
  shapes, and a non-increasing history makes "outdated" ambiguous. A version that is greater but smaller than the
  suggestion (a minor bump for a breaking change) is **allowed with a warning** (`SCHEMA_VERSION_UNDERSTATES_CHANGE`):
  the suggestion is a heuristic and the admin may know that no existing content is affected. The first version of an
  app may use any valid version (an import keeps its own, such as `2.1.0`).
- **A12**: Local ports: the seeded FTM app is `http://localhost:5720/` (ftm-cms 5720–5729; the CMS 5710–5719; 8080 and
  4200 are not used). Completed specs (010, 011) keep their historical text.

## Answered questions

Q1–Q6 were answered by the user on 2026-10-22 (Clarifications, session 2). Follow-ups outside this feature:

- A bulk "re-resolve all outdated contents of an app" action (Q3).
- FTM 3.0.0 is designed by ftm-dev against the contract and then imported or built in the builder by an admin (Q6).
