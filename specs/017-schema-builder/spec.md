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

Amended 2026-10-22 (fourth session): **one active schema version per app and versioned contents** (Clarifications,
session 4). Saving a schema version no longer makes it the one in use: an admin activates a version, and the active
version selects which content version the CMS launch preview and the public content URL serve. Every content has one
content version per schema version it was written for. The former "current version" (always the latest) is replaced by
the **active version** wherever it governs behaviour, and by the **latest version** where it is about numbering and
concurrent edits in the builder. Dev ports moved (A12).

Binding product decisions (from the user, 2026-10-22) are numbered **D1–D9** and cited below; the session-4 decisions
are **D10–D14**. Defaults the user asked to be flagged as assumptions are under **Assumptions** (A1–A4). The answers to
the open questions Q1–Q6 are binding too (Clarifications, session 2); defaults the user confirmed stay flagged as
assumptions (A2, A9, A11). Rules this amendment had to settle to reconcile D10–D14 with the rest of the spec are flagged
as assumptions **A13–A20** for the user to confirm.

## Vocabulary

- **Schema version**: an immutable, numbered (revision 1, 2, …) definition of an app's content schema (FR-001).
- **Latest version**: the app's schema version with the highest revision (also the highest `x-schema-version`, since
  versions only go up). The builder edits from it and new versions are numbered after it.
- **Active version**: the one schema version per app that is in use (D10). It is what `GET /api/apps/:id/schema`
  returns, what `apps.schema` holds, and what selects the served content version (D12).
- **Content**: an app's document in one language with a name (identity: app, language, name).
- **Content version**: one immutable snapshot of a content written for one schema version: its authoring document, its
  pinned schema version, its references and its resolved snapshot (D11).
- **Live content version**: the newest content version of a content for a given schema version (D11: "the newest one is
  used"). A content has at most one live version per schema version.
- **Served content version**: the content's live version for the app's active version: what the CMS launch preview and
  the public content URL return (D12).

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
- Q: Is a content PATCH that only renames it a "re-save"? → A: ~~Yes~~ **Superseded by session 4 (A18)**: a rename
  changes only the content and creates no content version.
- Q: Re-resolve: does it re-validate against the current version? → A: Re-resolve refreshes only the resolved snapshot
  of a content version's authoring document, against that version's pinned schema version (session 4: it creates a new
  content version for the same schema version with the same document). Writing for another schema version is a save
  with a target schema version (FR-009).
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
  contract (§3.4). Duplicates stay refused (`SCHEMA_VERSION_TAKEN`). The version must be greater than the latest one
  (session 4: "latest", A13); what happens otherwise was left to this spec: **refused** (409
  `SCHEMA_VERSION_NOT_GREATER`), assumption A11.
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
  `CONTENT_NOT_RESOLVED` when it has references but no snapshot at all. Session 4 keeps this rule and applies it to the
  served content version (FR-010).
- Q: Is exposing `X-Content-Schema-Version` to scripts optional? → A: No: `Access-Control-Expose-Headers` must list it;
  ftm-cms's CORS-enforced end-to-end test shows the game cannot read it otherwise.
- Q: Which local URL does the seeded FTM app use? → A: `http://localhost:5720/`. The user moved ftm-cms to ports
  5720–5729 and the CMS to 5710–5719; 8080 and 4200 are off-limits in fixtures, seeds, tests and docs of this feature.

### Session 2026-10-22 (4): active schema version and versioned contents (the user's decisions)

- **D10** Q: Does saving a schema version put it in use? → A: No. An app has several immutable, numbered schema
  versions (FR-001) and exactly **one active version**. Saving a new version does not activate it; an **admin**
  activates a version explicitly and can switch back to an older one. Activation is audited the way schema saves are
  (who and when, insert-only). The former "current version" becomes the active version wherever it governs behaviour.
- **D11** Q: Are contents versioned? → A: Yes. A content has several **content versions**; each is snapshotted to one
  schema version: its authoring document, pinned schema version, references and resolved snapshot. Saving content under
  a different schema version creates a new content version and never overwrites the one made for another schema
  version. With several content versions under the same schema version, the newest one is used.
- **D12** Q: Which content version is served? → A: The active schema version dictates it, for **both** the CMS launch
  preview and the public content URL the game loads (they are the same URL, `publicUrl`). Switching the active version
  switches what the public URL serves; no content version is rewritten. `X-Content-Schema-Version` is the served
  content version's schema version.
- **D13** Q: Can activation leave contents without a document? → A: No. Activation is **refused until every content of
  the app has a content version for the target schema version**; the refusal lists the contents that are missing one.
  Editors therefore create and edit content versions against a saved, not-yet-active schema version: content create and
  update take a **target schema version**, defaulting to the active one. An editor starts a content version for a new
  schema version **from an existing content version: the CMS copies its authoring document and validates it against the
  target** (prepare), the editor fixes what the target refuses in the target's form, and saves it for the target.
- **D14** Q: What about an app's first version? → A: It becomes active automatically, including the start-up import of
  an app's legacy schema (FR-016).
- Q: Ports? → A: The standalone API's dev default (`PORT` unset, `npm run dev` / `npm start`) moves to **5713**; the
  frontend dev server is **5712** (the user's CMS block is 5710–5719). Inside containers the API stays on **3000**.
  Older specs that mention 8080 stay as written (A12).

Follow-up decisions (from the user via the coordinator, after cl-cms-app's T009/T010 review; binding):

- Q: Baseline for the version suggestion and for "greater than"? → A: The **latest** saved version, not the active
  one. Version strings only ever go up; activating an older version does not change the next number
  (`SCHEMA_VERSION_NOT_GREATER` compares with the latest). This confirms A13.
- Q: What does `schemaOutdated` compare? → A: A content version's schema version with the app's **active** schema
  version (FR-014).
- Q: Do references in inactive content versions count? → A: Yes: they appear in usages ("Used in") and block deletes
  (409 `REFERENCED`), because re-activating that schema version would serve a dangling reference (A15).
  `referencesOutdated`, `outdatedReferences` and re-resolve are **per content version** (FR-012).
- Q: Is `object` → `map` additive when fields differ? → A: Settled in contract §3.4: the node change is
  `TYPE_WIDENED`, and the fields are then compared by key like any object's, each difference listed as its own change
  (for example `FIELD_REMOVED`, `REQUIRED_FIELD_ADDED`); the bump is the strongest of them. Likewise `map` → `object`
  is `MAP_CLOSED` plus the field changes.

Reconciled by this amendment (flagged as assumptions for the user to confirm): the version suggestion compares with
the latest version (A13); content versions are append-only (A14); delete guards and usages count live content versions
(A15); the previous release's writes are adopted as content versions (A16, A10); a schema written by the previous release
is imported but not activated (A17); a rename creates no content version (A18); a content without a version for the
active schema is not served (A19); outdated references and stale snapshots do not block activation (A20).

## User Scenarios & Testing *(mandatory)*

### US1 - An admin designs an app's schema in the builder (P1)

The builder edits a CMS-native field tree (the **definition**). Saving it creates an immutable, numbered version; the
CMS compiles it to JSON Schema 2020-12 for validation and for the content form (D2). Saving never activates it, except
for the app's first version (D10, D14).

1. **Given** an app and an admin, **When** the admin saves a definition with fields of every supported type (string,
   integer, number, boolean, enum, closed object, array, map with optional named keys, primitive union, reusable named
   definition, reference to a grapheme, word or sound or any combination) and every supported constraint (required,
   default, minimum/maximum, minLength/maxLength, minItems/maxItems, pattern, title, description), **Then** a new
   version is stored with the next revision number, the definition, its compiled authoring schema and its compiled
   public schema, and the response lists the guardrail warnings (US3). The new version is **not active** unless it is
   the app's first; the active version, `apps.schema` and every served content are unchanged.
2. **Given** property names with spaces and any casing (`"Select your player"`, `RightToLeft`, `title`), **Then** they
   are kept exactly as written in the compiled schema and in content documents (wire format).
3. **Given** a definition, **When** the admin asks the CMS to check it without saving, **Then** the CMS answers with the
   compiled schemas, the errors that would refuse a save and the warnings, and stores nothing.
4. **Given** a saved version, **Then** it never changes; every later save is a new version. An admin can list an app's
   versions and read any of them (definition, compiled schemas, warnings, who saved it and when, whether it is active
   or latest, how many contents have a version for it and how many are missing one).
5. **Given** two admins editing the same app, **When** the second saves a definition based on a revision that is no
   longer the latest, **Then** the save is refused as a conflict, naming the latest revision.
6. **Given** the top-level schema version (`x-schema-version`) of a new definition equals that of an earlier version
   of the app while the definition differs, **Then** the save is refused (`SCHEMA_VERSION_TAKEN`); **given** it is not
   greater than the latest version's, **Then** the save is refused (`SCHEMA_VERSION_NOT_GREATER`, A11).
7. **Given** a definition compared with the app's **latest** version (A13), **When** the admin checks or saves it,
   **Then** the response suggests the next schema version: the next major when a change is breaking for existing
   content, the next minor when changes are only additive, the next patch when only annotations changed (titles,
   descriptions, defaults, picker hints, field order), the latest version when nothing changed, and `1.0.0` when the app
   has no version; it lists every breaking and additive change found with its path (Q4).
8. **Given** the admin saves with a version that understates the change (for example a minor bump for a breaking
   change), **Then** the save is accepted with the warning `SCHEMA_VERSION_UNDERSTATES_CHANGE` (A11).
9. **Given** a non-admin (editor, contributor), **When** they try to save, check, import or activate, **Then** they are
   refused; any signed-in user can read schemas, versions and activations (D9, D10).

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
   **Then** the app's stored schema is imported as its version 1 without anyone acting and **becomes active** (D14,
   activation recorded by `system`), and each of its contents whose schema version string matches gets a content
   version for it built from its stored document (D1, FR-016).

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

### US4 - Editors author content versions with the form, and references resolve on save (P1)

1. **Given** an app with an active version, **Then** the content form is rendered from the compiled authoring schema of
   the **target** schema version (default: the active one; the frontend keeps rjsf and Ajv; D2), and reference fields
   are marked so the frontend shows its grapheme, word and sound pickers.
2. **Given** a reference field, **Then** the authoring document stores the reference as its type and id; free text is
   refused for reference fields (D7). Plain string fields stay free, including strings with a picker hint (`pickFrom`,
   the imported `x-cms-source`).
3. **Given** an editor saves content (create, or an update with a document) for a target schema version (default: the
   active one; any saved version may be the target, D13), **Then** the document is validated against the target; each
   reference must exist and belong to the content's language; the CMS stores a **new content version**: the authoring
   document, pinned to the target, its references, and a **resolved document** in which every reference is replaced by
   the full public grapheme, word or sound object (D7, D11, Q1). The content's versions for other schema versions are
   not touched.
4. **Given** a reference to a grapheme, word or sound that does not exist, or that belongs to another language (a
   sound's language is its grapheme's), **Then** the save is refused with 422 naming the path of each bad reference.
5. **Given** a content, **When** anyone fetches it from the public endpoint (the URL the CMS launch preview opens and
   the game loads), **Then** they receive the **served content version** (the live version for the active schema
   version, D12) as its resolved document (never a `{ type, id }` reference: see US5.5), with
   `X-Content-Schema-Version` = that content version's schema version; grapheme, word and sound objects carry only the
   public projection (contract §6), with absolute public audio URLs per sound and per word and a public image URL when
   the grapheme has an image; a sound object names its grapheme (`{ id, text }`).
6. **Given** a content's language is changed, **Then** the references of the content version saved with the change are
   checked against the new language; its other live versions are flagged `wrong-language` where they no longer match
   (A18).
7. **Given** a content with several content versions for the same schema version, **Then** the newest one is the live
   one: it is the one served (when that schema version is active), shown in the form and counted for activation (D11).
8. **Given** a rename only (no document, no language change), **Then** only the content's name changes; no content
   version is created (A18).

### US5 - Stale references and stale snapshots are flagged, never silently changed (P2)

1. **Given** a saved content version, **When** a grapheme, its sounds or phonemes, a sound, or a word it references
   changes in a way that changes its public projection, **Then** no public document changes, and the content version is
   flagged "references outdated" with the paths and reasons (D8).
2. **Given** an outdated content version, **When** an editor asks to re-resolve the content for a schema version
   (default: the active one), **Then** a new content version for that schema version is created with the same authoring
   document and a snapshot rebuilt from the current graphemes, words and sounds; the flag clears. Re-resolve is per
   content (a bulk action is a possible follow-up, Q3).
3. **Given** a content version pinned to a schema version other than the app's active one, **Then** that content
   version shows "schema outdated" (A1); a content shows it when the version shown for it is (it has no live version
   for the active schema version, or is unversioned). Its content versions stay valid against their own schema
   versions.
4. **Given** published content, **Then** it never changes without an editor or admin action: an editor's save or
   re-resolve, or an admin's activation (D8, D12).
5. **Given** a served content version whose snapshot is stale (any reason, including a later edit by the previous
   release), **When** it is fetched publicly, **Then** its last resolved snapshot is served. **Given** a served content
   version with references and no snapshot, or a content without any content version whose stored document holds
   references, **Then** the public endpoint answers 409 `CONTENT_NOT_RESOLVED` and never returns the references; after an
   editor re-resolves it, the snapshot is served.

### US6 - Referenced phonics cannot be deleted, and usage is visible (P2)

1. **Given** a grapheme, sound or word that a **live** content version references (for any schema version, active or
   not, since an admin can activate it again; A15), **When** an editor deletes it, **Then** the delete is refused with
   409 naming how many contents use it (D8). Deleting a grapheme is also refused when one of its sounds is referenced,
   and deleting a sound when its grapheme is referenced (Q1).
2. **Given** a grapheme, sound or word, **Then** anyone signed in can list where it is used: app, content, language,
   schema version (and whether it is the active one) and the references inside each live content version (a
   grapheme's list includes references to its sounds).
3. **Given** a referenced item is no longer referenced by any live content version (the content was re-saved without it
   for every schema version that used it, or deleted), **Then** it can be deleted again. References held only by
   superseded content versions do not block a delete (A15).
4. **Given** a referenced sound's or word's audio, or a referenced grapheme's image, **When** an editor deletes the
   file, **Then** it is allowed and the content versions using it are flagged "references outdated" (`changed`) (A9,
   Q2).

### US7 - The old schema endpoints are retired expand/contract style (P2)

1. **Given** the old ways to set a schema (`POST /api/apps` with a JSON Schema, `PATCH /api/apps/:id`
   with `schema`, `POST /api/apps/:id/schema/reload`), **Then** they keep working in this release, marked deprecated
   in the API description and with a `Deprecation` response header, and each one now goes through the import and
   creates a new version (so the CMS remains the owner) (D1). Like every save, the new version is active only when it
   is the app's first (D10, D14): a `PATCH` with `schema` or a reload no longer changes the schema in use.
2. **Given** the previous API release runs against the migrated database (image rollback), **Then** it keeps working:
   the app's `schema` and `schemaVersion` columns always hold the **active** version's compiled authoring schema
   without its `x-cms-ref` annotations (the previous release cannot compile them; T022), and
   each content's `data` and `schema_version` columns hold the authoring document of its served content version (A16).
3. **Given** `POST /api/apps` with only a name and a URL (amended 2026-10-23, T023), **Then** the app is registered
   without a schema and nothing is fetched: it is `needs-import` with the problem `SCHEMA_MISSING`, refuses content
   writes (422 `SCHEMA_REVISION_UNKNOWN`) until an admin saves a first version (activated) or imports one. Fetching
   from the app URL happens only on an admin's explicit import (or the deprecated reload).
4. A later release (not this one) removes the deprecated endpoints, the reload's app-URL fetch and `schemaFetchedAt`.

### US8 - An admin activates a schema version, and can switch back (P1)

1. **Given** an app whose every content has a content version for revision N, **When** an admin activates revision N,
   **Then** N becomes the active version; `GET /api/apps/:id/schema`, `apps.schema` and `apps.schemaVersion` are N's;
   each content's public URL serves its live content version for N with `X-Content-Schema-Version` = N's schema
   version; no content version is created or changed; the activation (who, when, from which revision) is recorded and
   listed (D10, D12).
2. **Given** some contents have no content version for revision N, **When** an admin activates N, **Then** the
   activation is refused with 409 `ACTIVATION_BLOCKED` listing every such content (id, name, language, reason); nothing
   changes (D13). The same list is readable beforehand (readiness).
3. **Given** revision N is active and revision M < N was active before, **When** an admin activates M, **Then** the
   public URLs serve the contents' live versions for M again (D10: switch back), under the same completeness rule.
4. **Given** revision N is already active, **When** an admin activates it again, **Then** the answer is 200 and nothing
   is recorded.
5. **Given** a content edited by the previous release and not yet adopted (A16), **When** an admin activates any
   version, **Then** the activation is refused (`ACTIVATION_BLOCKED`, reason `previous-release-edit`) until an editor
   re-resolves that content, so the edit is never lost.
6. **Given** an editor or contributor, **When** they try to activate, **Then** they are refused (403).

### US9 - Editors prepare content for a not-yet-active schema version (P1)

1. **Given** a saved, not-yet-active revision N and a content with a live version for the active revision, **When** an
   editor asks to prepare a content version for N (optionally naming the source content version; default: the served
   one), **Then** the CMS copies the source's authoring document, validates it against N (schema and references) and
   returns the copy with every issue at its path; nothing is stored (D13).
2. **Given** the prepared copy, **When** the editor fixes it in N's form and saves it with target N (and the source as
   `basedOnVersionId`), **Then** a content version for N is stored; the public URL still serves the active revision's
   version (D11, D12).
3. **Given** the prepared copy has no issue, **Then** the editor may save it unchanged for N.
4. **Given** every content has a version for N, **Then** N's readiness reports no blocking content and N can be
   activated (US8).
5. **Given** a new content is created with target N (not active), **Then** it has a content version for N only; its
   public URL answers 409 `CONTENT_VERSION_MISSING` until N is activated or the content gets a version for the active
   revision (A19), and it blocks activating any revision it has no version for.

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
- A save whose version is lower than or equal to the latest one; a first version whose suggestion is `1.0.0` but the
  admin keeps an imported `2.1.0` (allowed: any valid version when there is no version yet).
- An admin saves a version based on an older (non-latest) revision's definition: allowed when `baseRevision` is the
  latest revision (the builder may load any version's definition; the base is about concurrency, A13).
- A legacy schema whose version string is taken or not greater than the latest version (written by the previous
  release): the app becomes `needs-import` with the reason (FR-016).
- An as-is fragment that does not compile or refers to a missing named definition.
- A content saved while an admin activates a version: the activation re-checks completeness atomically; a content
  created meanwhile without a version for the target makes the activation 409.
- A content version saved for revision N while N is being activated: it is the live version if it is the newest one
  when the activation commits; the mirror columns follow the live version at commit time.
- An app with no contents: any version can be activated.
- Switching back to an older revision whose content versions have stale snapshots or outdated references: allowed
  (A20); they are served as their last snapshots and flagged.
- A referenced grapheme deleted in a race with a content save (no foreign keys): the content version is flagged with a
  `missing` reference; the public document keeps its snapshot.
- The previous release edits a content during an image rollback window: it writes `app_contents.data` only. The new
  release adopts the edit as a content version at start-up or before its next write to that content, pinned to the
  schema version whose string the previous release stamped (A16); until then the content is flagged and the public URL
  keeps serving the last served content version. An edit whose stamped string matches no schema version cannot be
  adopted: the content stays flagged, and the admin resolves the app's `needs-import` first.
- The previous release creates a content: it has no content version; the new release adopts it the same way. Without a
  matching schema version it stays unversioned: served as its document when that has no references at the active
  version's reference fields, else 409 `CONTENT_NOT_RESOLVED`.
- The previous release deletes a content: its content versions and reference rows are orphans; the start-up sweep
  removes them, and guards and usages ignore rows whose content is gone.
- A stored legacy schema that cannot be imported (too deep, a cycle, an unsafe pattern): the app stays on its legacy
  schema, reported as needing an import, and every other app still migrates.
- A content version is large (FTM: 0.7–2 MB authoring, the same again resolved): every save stores a new one (A14).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** (D1, D2, D10): Each app has versioned schema definitions owned by the CMS. A version holds a revision number
  (1, 2, … per app), the top-level schema version string, the definition, the compiled authoring schema, the compiled
  public schema, its provenance (builder, import from upload, import from the app URL, legacy migration) and who saved
  it when. Versions are immutable. An app with at least one version has exactly one **active** version.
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
- **FR-008** (D9, A1, Q4, A13): Saving requires an admin; it is refused with 409 when the base revision is not the
  latest (`SCHEMA_REVISION_CONFLICT`), when the schema version string was used by an earlier version of the app
  (`SCHEMA_VERSION_TAKEN`), and when it is not greater than the latest version by semantic-version precedence
  (`SCHEMA_VERSION_NOT_GREATER`, A11). Saving an identical definition with the latest schema version creates nothing
  and returns the latest version. A save never changes the active version, except that an app's first version becomes
  active (D14).
- **FR-008a** (Q4, A13): Check, save and import responses carry a version suggestion computed by comparing the
  definition with the latest version (contract §3.4): bump (`major` | `minor` | `patch` | `none` | `initial`), the
  suggested version, and the breaking and additive changes, each with a code and path. A saved version stores its
  suggestion.
- **FR-009** (D7, D11, D13): Content create and update with a document take a **target schema version** (revision;
  default the active one; any saved revision of the app). They validate the authoring document against the target, then
  check every reference (exists, same language as the content; a sound through its grapheme), then store a **new
  content version**: the authoring document, the pinned target, the reference records, and the resolved document.
  Failures are 422 `CONTENT_INVALID` with an issue per path. Content versions are immutable; versions for other
  schema versions are never touched (A14).
- **FR-010** (D7, D8, D12): `GET /api/public/contents/:id`, unchanged in path, CORS and caching, serves the content's
  **served content version** (its live version for the active schema version) and never serves an unresolved
  reference: that version's resolved snapshot whenever one exists (stale or not), its authoring document only when it
  has no references, and 409 `CONTENT_NOT_RESOLVED` when it has references but no snapshot. A content with versions but
  none for the active version answers 409 `CONTENT_VERSION_MISSING` (A19). A content with no version at all (legacy or
  written by the previous release, not adopted) is served as its stored document when that holds no references, else
  409 `CONTENT_NOT_RESOLVED` (contract §6.6). 200 responses from a content version carry `X-Content-Schema-Version`
  (the served version's schema version), which `Access-Control-Expose-Headers` must list. The CMS launch preview uses
  this URL (`publicUrl`); there is no other preview path.
- **FR-010a**: The public schema's reserved definitions are exactly the JSON of contract §5.3, appended after the app's
  definitions in the fixed order, and compiled schemas use the key order of contract §5.1.
- **FR-011** (D7, Q1): The public grapheme, word and sound projections are defined in contract §6: no notes or audit
  timestamps; absolute public audio URLs per sound and per word; a public image URL when the grapheme has an image,
  served by a new public route `GET /api/public/graphemes/:id/image` with the same treatment as the public audio routes.
- **FR-012** (D8): Flags and re-resolve are **per content version**. A content version whose references' current public projections differ from its snapshot (or whose
  target is missing or in another language) is flagged `referencesOutdated`, with `outdatedReferences`; an editor can
  re-resolve the live content version of a schema version, which creates a new content version for it with the same
  document and a fresh snapshot. Nothing changes a stored content version. A content's summary carries the flags of
  its served version (and each live version's in its `versions` list).
- **FR-013** (D8, Q1, A15): References are recorded per live content version (path, type, id, fingerprint of the
  projection). Deleting a grapheme or word, a sound, a sound of a grapheme, or a grapheme with a sound referenced by a
  live content version of an existing content is refused with 409 `REFERENCED`. "Where used" endpoints list the usages
  of a grapheme (with its sounds), a sound and a word, per live content version with its schema version. Deleting a
  referenced item's audio or image is allowed and flags the content versions (A9).
- **FR-014** (A1): A content version is `schemaOutdated` when its schema version is not the app's active schema
  version. A content (summary and detail) is `schemaOutdated` when it has no live content version for the active
  schema version (unversioned contents included); writing a version for the active schema version clears it. The
  activation readiness (FR-019) answers the same question for any target revision.
- **FR-015** (D1, US7): The deprecated endpoints keep working through the import and versioning path and answer with
  `Deprecation`; the API description marks them `deprecated`. The versions they create follow FR-008 (active only when
  first). A schema they cannot import is 422 `IMPORT_FAILED`; one that imports with errors 422
  `SCHEMA_DEFINITION_INVALID`. Creating an app with only a name and a URL is not deprecated: it registers the app
  without a schema and never fetches (T023).
- **FR-016** (D1, D14, US2.6, A16, A17): At start-up, every app without a version is imported from its stored schema
  as version 1 (provenance `legacy`, by `system`) and that version becomes active (activation by `system`),
  idempotently. An app whose stored schema differs from its active version's mirror (written by the previous
  release) gets that schema imported as a new version that is **not** activated, and `apps.schema`/`schemaVersion` are
  restored to the active version's (A17). Then every content written outside this release (no content version, or
  edited by the previous release since this release last wrote it) whose stored schema version string names a version
  of its app is **adopted**: a content version for that schema version is created from the stored document (provenance
  `adopted`, by the stored `updated_by`), with its references resolved; no re-validation (the writer validated it
  against that version's schema). An app whose stored schema cannot be imported stays legacy (validated as before) or on
  its active version, and reports `schemaStatus: "needs-import"` with the reasons (also when the legacy schema's version
  string is taken or not greater than the latest one). Content versions and references of contents that no longer exist
  are removed. Start-up never fails because of an app's schema or content (Q5).
- **FR-017** (expand/contract, 016): One expand migration adds the new tables and nullable columns, with a guarded down
  file (016 rules: every migration ships a down; the up → down → up round trip of `npm run test:db` covers it); nothing
  is dropped, renamed or tightened. The app's `schema` and `schemaVersion` columns keep holding the active version's
  compiled authoring schema without its `x-cms-ref` annotations (amended by T022: the previous release's strict Ajv
  does not register `x-cms-ref`, so it could not compile a version with reference fields; the `{ type, id }` objects
  are still validated by their own keywords; API responses serve the full compiled schema), and each content's `data` and `schema_version` its served content version's document and
  schema version (else its newest live version's), so the previous release keeps working. One exception: while an app
  is `needs-import` because the previous release wrote a schema that cannot be imported, `apps.schema` keeps that
  schema (so the problem can be reported and re-tried) until an admin activates a version; this release validates and
  serves from the active version meanwhile.
- **FR-018**: Limits: a definition has at most 5,000 nodes and 200 named definitions; keys 1–200 characters; titles
  ≤ 200, descriptions ≤ 2,000 characters; at most 500 enum values; bodies within the existing 5 MB limit of `/api/apps`.
- **FR-019** (D10, D12, D13): Activation (`POST /api/apps/:id/schema/versions/:revision/activate`, admin) makes a saved
  version the active one. It is refused with 409 `ACTIVATION_BLOCKED` while any content of the app has no live content
  version for the target (`missing-version`) or has an unadopted edit by the previous release
  (`previous-release-edit`), listing every such content; otherwise, atomically, it sets the active version, rewrites
  `apps.schema`/`schemaVersion` and each content's mirror columns (FR-017) from the target, and records the activation
  (who, when, previous revision). Activating the active version is a no-op (200). Any older version can be activated
  again (switch back). Activations are listed newest first; a version's readiness (the blocking list) can be read
  without activating.
- **FR-020** (D11): Content versions are listed per content (newest first, with schema revision, provenance, author,
  time, `live` and `served`) and each can be read with its authoring document and outdated references. The content
  detail shows the live version for a requested schema revision, else the served one, else the newest live one.
- **FR-021** (D13): Prepare (`POST …/contents/:contentId/versions/prepare`, editor) copies a source content version's
  authoring document (default: the served version, else the newest live one, else the stored document of an unversioned
  content) and validates it against a target revision (schema and references), returning the copy and its issues
  without storing anything. A save may record the source as `basedOnVersionId`.
- **FR-022** (ports): With `PORT` unset the API listens on 5713 (was 3000); the container image keeps `PORT=3000`;
  `.env.example`, README and `env.README.md` say so, and name the frontend dev server's 5712 as the origin it serves in
  development.

### Key Entities

- **Schema version**: app, revision, schema version string, definition, compiled authoring schema, compiled public
  schema, provenance, created at/by. The app points at its **active** one; its latest one is the highest revision.
- **Schema activation**: app, activated version (id, revision), the previously active version, activated at/by.
  Insert-only.
- **Definition**: the CMS-native field tree (contract §2): a root object or map, named definitions, nodes.
- **Content** (existing, changed): app, name, language, created/updated at/by; its stored `data`/`schema_version`
  mirror its served (else newest live) content version for the previous release, plus when this release last wrote
  them (`synced_at`).
- **Content version**: content, pinned schema version, authoring document, resolved document (null when it has no
  references), provenance (`editor`, `re-resolve`, `adopted`), the version it was based on, created at/by. Immutable.
- **Content reference**: live content version, path in the document, referenced type (`grapheme` | `word` | `sound`)
  and id, fingerprint of the projection it was resolved with.
- **Public grapheme / word / sound**: the projections served inside resolved documents (contract §6).
- **Version suggestion**: the bump, the suggested version and the breaking/additive changes between a definition and
  the app's latest version (contract §3.4); stored with each saved version.

## Success Criteria *(mandatory)*

- **SC-001**: For the FTM 2.1.0 schema, every document of the round-trip corpus (at least 40 documents: the seeded
  starter, the full English document and targeted invalid variants of every constraint) gets the same valid/invalid
  verdict from the original and from `compile(import(original))`; the import has 0 as-is fragments.
- **SC-002**: A definition with a container at depth 9 is refused on save in 100% of cases; at depth 4–8 it saves and
  returns the same warnings as the check endpoint.
- **SC-003**: Every reference in a public content document is a full public object; no public document contains
  grapheme notes or audit timestamps.
- **SC-004**: Changing a referenced grapheme, sound, phoneme or word never changes a public document; it flags the
  content version until an editor re-resolves it.
- **SC-005**: A grapheme, sound or word referenced by a live content version cannot be deleted (409) in 100% of
  attempts through the API.
- **SC-006**: The previous API release works against the migrated database: its app and content endpoints still answer,
  it validates against the active version's schema, and its edits are adopted as content versions on the next start
  (checked against the 016 expand/contract rules and the round-trip test).
- **SC-007**: cl-cms-app and ftm-cms can implement against `contracts/schema-builder-contract.md` alone.
- **SC-008**: For every breaking-change kind of contract §3.4, a check of a definition containing only that change
  suggests the next major version and lists it; additive-only and annotation-only definitions suggest minor and patch.
- **SC-009**: The API's public schema for ftm-cms's 3.0.0 authoring schema equals ftm-cms's generated
  `content-schema-3.0.0.public.json` byte for byte, and its `cms-*` definitions equal contract §5.3 byte for byte.
- **SC-010**: No public content response ever contains a `{ type, id }` reference.
- **SC-011**: Activating a revision changes the public document and `X-Content-Schema-Version` of every content of the
  app to its live version for that revision, and activating the previous revision restores them byte for byte; no
  content version row is inserted or changed by either activation.
- **SC-012**: An activation with any content missing a version for the target is refused in 100% of attempts and lists
  exactly the missing contents; saving a schema version never changes a public document.

## Assumptions

Flagged defaults the user asked for (D9):

- **A1** (revised for D10–D13): Each schema save creates an immutable version, active only when it is the app's first.
  Each content version stays pinned to the schema version it was written for and is "schema outdated" while that is
  not the active schema version; a content is, while it has no content version for the active schema version. Writing
  for another schema version creates another content version.
- **A2**: The top-level schema version string (`x-schema-version`) is set by the admin, must be a semantic version
  (`MAJOR.MINOR.PATCH`, optional pre-release) and is unique per app: it is the identifier the app (game) sees, so two
  different schemas never share it. The CMS suggests it (Q4).
- **A3**: Schemas are per app, not shared across apps.
- **A4**: Admins edit and activate schemas; editors (and admins) author content; contributors read.

Other assumptions:

- **A5**: No server-side drafts: the builder keeps unsaved work client-side and uses the check endpoint for live
  errors and warnings. Every save is a version. Prepare (FR-021) is likewise a check that stores nothing.
- **A6**: Import may be used again later (it produces a new version through a normal save); "once" means the CMS never
  re-fetches by itself.
- **A7**: The resolved document's absolute URLs use the public base at save time (`PUBLIC_API_BASE`, else the request's
  origin), like `publicUrl`. Fingerprints ignore the base, so a base change does not flag content as outdated.
  Adoption at start-up uses `PUBLIC_API_BASE` (no request); when it is unset, adoption leaves references unresolved
  (the content version then answers 409 `CONTENT_NOT_RESOLVED` until re-resolved).
- **A8**: Staleness is computed when contents are read (exact, no background job). Lists of an app's contents compute it
  in one pass per language.
- **A9**: Deleting a sound's audio or a grapheme's image is not a delete of a referenced item: it is allowed, and the
  content versions using it become "references outdated" (`changed`; their snapshot's URL answers 404 until
  re-resolved). Confirmed by the user (Q2).
- **A10** (revised): The previous release stays usable during a rollback window. It reads and writes the mirror
  columns (`apps.schema`, `app_contents.data`). Contents it edits keep serving their last served content version
  (flagged `previous-release-edit`) until the edit is adopted (A16); contents it creates are unversioned until adopted.
- **A11** (Q4, recommended and flagged): a new version's schema version must be **greater** than the latest one by
  semantic-version precedence; a lower or equal one is **refused** (409 `SCHEMA_VERSION_NOT_GREATER`, with the latest
  and the suggested version). Why refuse rather than allow: the game and caches compare versions to detect new content
  shapes, and a non-increasing history makes "outdated" ambiguous. A version that is greater but smaller than the
  suggestion (a minor bump for a breaking change) is **allowed with a warning** (`SCHEMA_VERSION_UNDERSTATES_CHANGE`):
  the suggestion is a heuristic and the admin may know that no existing content is affected. The first version of an
  app may use any valid version (an import keeps its own, such as `2.1.0`). Activating an older version does not
  change this rule: numbering is about the history, activation about use.
- **A12** (revised): Local ports: the seeded FTM app is `http://localhost:5720/` (ftm-cms 5720–5729). The CMS uses
  5710–5719: the frontend dev server 5712, the standalone API 5713 (its `PORT` default); inside containers the API
  stays on 3000. 8080 and 4200 are not used by this feature. Completed specs (010, 011, …) that mention 8080 keep
  their historical text.
- **A13** (reconciled): The version suggestion, the "not greater" rule and the save conflict compare with the **latest**
  version, not the active one: the builder edits from the latest, a new version must be numbered after every existing
  one (A11), and two admins conflict on the history, not on what is in use. The comparison is structural, between the
  definitions; it does not look at contents.
- **A14** (reconciled): Content versions are append-only: every save, re-resolve and adoption inserts one; none is ever
  updated or deleted except with its content. Pruning superseded versions is a possible follow-up (FTM documents are
  0.7–2 MB, stored twice per version).
- **A15** (reconciled; the "inactive versions count" part confirmed by the user): Delete guards and usages count the
  references of **live** content versions of existing contents for every schema version, active or not, because
  re-activating that schema version would serve a dangling reference. References of **superseded** content versions
  (an older one for the same schema version) do not count: they are never served again (D11: the newest is used) and
  stay only as history.
- **A16** (reconciled, replaces the earlier `snapshot-stale` rule): The previous release writes only
  `app_contents.data`/`schema_version`/`updated_at`. This release detects such a write (`updated_at` ≠ its own
  `synced_at`, or a content without a version) and **adopts** it as a content version pinned to the schema version
  whose string the previous release stamped, resolving its references: at start-up, before its own next write to that
  content, and on re-resolve. Until adopted, the content is flagged `previousReleaseEdit` and the public URL keeps
  serving the last served content version; activation is refused (FR-019) so the mirror rewrite cannot lose the edit.
- **A17** (reconciled): A schema the previous release wrote to `apps.schema` is imported at start-up as a new version
  but is **not** activated (D10: activation is an admin action), and `apps.schema` returns to the active version's.
  Contents the previous release saved against it are adopted for that new version; the public URL serves them once an
  admin activates it.
- **A18** (reconciled, replaces the session-1 "rename is a re-save"): A `PATCH` with only a name changes the content and
  creates no content version. A language change creates a content version for the target (from the given document, or
  from the target's live version) checked in the new language; the content's other live versions are flagged
  `wrong-language` where they no longer match, not rewritten.
- **A19** (reconciled): A content whose versions exist but none for the active schema version (created or kept only for
  a not-yet-active version) is not served: 409 `CONTENT_VERSION_MISSING`. Serving another schema version's document
  would contradict D12.
- **A20** (reconciled): Outdated references and stale snapshots do not block activation; only a missing content
  version and an unadopted previous-release edit do (D13 names only the former; the latter protects data).

## Answered questions

Q1–Q6 were answered by the user on 2026-10-22 (Clarifications, session 2), and D10–D14 in session 4. Follow-ups outside
this feature:

- A bulk "re-resolve all outdated contents of an app" action (Q3).
- FTM 3.0.0 is designed by ftm-dev against the contract and then imported or built in the builder by an admin (Q6).
- Previewing a not-yet-active schema version's content versions in the launched app before activating it (D12 serves
  only the active version; a preview URL per content version is a possible follow-up).
- Pruning superseded content versions (A14).
- Helping editors move FTM 2.1.0 contents to 3.0.0: prepare copies the document verbatim, so every string `StoneText`
  becomes a `CONTENT_INVALID` issue to re-pick by hand; mapping strings to references by text is a possible follow-up.
