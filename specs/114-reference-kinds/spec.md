# Feature Specification: New reference kinds (syllables and sentences)

**Feature Branch**: `114-reference-kinds` (from `origin/develop` at `0a5a16f`)

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "New reference kinds (Git Issue #114, roadmap Stage 2 F9): gameplay schemas can reference
sentences and syllables in the language library, as they already reference graphemes, words and sounds; each new kind
gets a public audio route for games, usages listing real references, and delete protection; MCP tools and specs
updated. UI audio is out of scope."

**Issue**: [#114](https://github.com/curiouslearning/cl-cms-express-api/issues/114) in
curiouslearning/cl-cms-express-api ("F9 · New reference kinds"). Roadmap: CMS Product Features, Staged plan, Stage 2,
F9. The folder takes the issue's number (`specs/114-*` was free on `develop`). This folder covers the API part only;
the web part (schema builder and content form) is a later pull request in `cl-cms-react-app`.

**Requirements touched**: R-11 (syllable and sentence recordings also at public URLs for games), R-12 (usages and the
`REFERENCED` delete guard now see real references to syllables and sentences), R-23 (a schema's reference fields may
allow the new kinds), R-24 (gameplay documents reference, check and resolve them), R-25 (the public document carries
their projections), R-28 (the language asset set includes the syllables and sentences live documents point at), R-38
(the MCP tools that name reference kinds). No new id.

## Overview

A schema app's definition (`cms-definition/1`) has `reference` fields whose `to` lists the library kinds an editor may
pick: today `grapheme`, `word` and `sound`. Syllables and sentences already live in the language library (with
recordings, usages routes and a `REFERENCED` delete guard), but no document can point at them, so their usages are
always empty and the guard never fires. This change adds `syllable` and `sentence` as reference kinds, end to end:

| Area | Change |
|---|---|
| Definition | `REFERENCE_KINDS` becomes `grapheme, word, sound, syllable, sentence` (canonical order; new kinds last) |
| Compiled schemas | Authoring: the reference's `type` enum lists them. Public: two new reserved definitions, `cms-syllable` and `cms-sentence` |
| Resolution | A reference is projected in the document's language: `{ type, id, text, audioUrl }`; missing → `REFERENCE_NOT_FOUND`, other language → `REFERENCE_WRONG_LANGUAGE` |
| Write safety | Referenced syllable and sentence rows are locked `FOR SHARE` in the save, as phonics rows are |
| Public audio | `GET /api/public/syllables/{id}/audio`, `GET /api/public/sentences/{id}/audio`: no credential, any origin, `no-cache`, strong ETag and 304 |
| Usages, delete | `GET /api/{syllables,sentences}/:id/usages`, the library's `usedBy` and `library_get_asset_usages` list the real references; a delete of a referenced one is `409 REFERENCED` |
| Outdated | A changed syllable or sentence flags the document's reference as outdated, like a word |
| Asset sets | Syllables and sentences a live document points at join the language's asset set |
| MCP | Tool schemas and descriptions that list reference kinds include the new ones |

## Clarifications

### Session 2026-12-17 (agent, from the issue, the living documents and the code; no human questions were needed)

- Q: UI audio (the parent app's UI text recordings) as a reference kind now or later? → A: **Later; out of scope.** The
  issue's own goal says "later" and the coordinator recorded the decision: games do not reference UI text today. The
  `ui_text` usages route keeps answering `[]`.
- Q: What does a resolved syllable or sentence carry (the public projection)? → A: `{ type, id, text, audioUrl }`,
  mirroring the word's projection without segments. A sentence's `gloss` is not projected: the word's projection does
  not carry its gloss either, and no game has asked for it. `audioUrl` is the absolute public audio URL, or null without
  a recording. The objects are open (readers ignore unknown keys), so a later key is additive.
- Q: Canonical order of the kinds? → A: The new kinds are appended (`…, sound, syllable, sentence`), so every existing
  schema compiles byte for byte as before and the four existing reserved definitions are unchanged. The two new
  reserved definitions are appended after `cms-grapheme-sound`, in the same order.
- Q: Is a fingerprint change expected when a recording is replaced? → A: No, as for words: the URL does not change, and
  the public route serves the new file at once (DEVSPEC section 6, "At once"). A recording added or removed changes
  `audioUrl` (null ↔ URL) and so flags the reference as outdated.
- Q: Do the new kinds join the language asset set (R-28)? → A: Yes. The DEVSPEC says phonemes, syllables and sentences
  join "only through a requirements rule" *because* documents could point only at graphemes, words and sounds; with the
  new kinds the same rule ("every item a live document points at") covers syllables and sentences. Phonemes still join
  only through a rule.
- Q: Do syllable and sentence views (`GET /api/syllables/:id`) gain a `publicAudioUrl` like words? → A: No. The public
  URL reaches games through the resolved document; the staff screens play recordings through the signed-in
  `GET /api/{syllables,sentences}/:id/audio`. YAGNI.
- Q: Who may read the public audio routes? → A: Anyone, as the word route: random UUIDs, the accepted MVP risk recorded
  for words. Non-UUID id → 400; unknown id or no recording → 404.
- Q: Migration? → A: None. `app_content_references.ref_type` is free text; no table or column changes.
- Q: What about the cross-project contract of spec 017 (`contracts/schema-builder-contract.md`, the ftm-cms byte test)?
  → A: That folder is merged history and is not edited. The four existing reserved definitions are untouched, so
  ftm-cms's byte-for-byte check still holds; the two new ones are recorded in the DEVSPEC and in this folder's contract.

### Analyze answers (2026-12-17)

- Q: `apps.references.ts` keeps its own copy of the kinds (`KINDS`), and `apps.service.ts`, `apps.types.ts`,
  `phonics.types.ts`, the MCP output schemas and `docs/openapi.yaml` spell out `grapheme | word | sound`. → A: Every one
  of them is changed to the five kinds (code reads `REFERENCE_KINDS`); a scenario covers each place a stale list would
  drop or refuse a new-kind reference (staleness, usages, tool output, contract test).
- Q: The task list puts the reserved definitions, the projector and the locks in separate tasks; is each green alone? →
  A: Yes: the definitions compile without a projector (the compile scenarios use no store), and the kind is added to
  `REFERENCE_KINDS` only in the task that also wires projection and locks, so no intermediate commit accepts a
  reference it cannot resolve.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A schema references syllables and sentences (Priority: P1)

An admin designing a game's schema allows `syllable` and/or `sentence` in a reference field. The definition checks,
saves and compiles; the public schema carries the matching reserved definitions.

**Why this priority**: Without the kind in the definition nothing else can happen.

**Independent Test**: Check and save a definition with `to: ["syllable", "sentence"]` through `POST /api/apps/:id/schema/check`
and the compile scenarios.

**Acceptance Scenarios**:

1. **Given** a definition whose reference allows `syllable` and `sentence`, **When** it is checked, **Then** it has no
   `REFERENCE_TYPES_INVALID` problem and its authoring schema's reference `type` enum is `["syllable", "sentence"]`.
2. **Given** the same definition, **When** it is compiled, **Then** the public schema's reference is an `anyOf` of
   `#/$defs/cms-syllable` and `#/$defs/cms-sentence`, and `$defs` holds exactly those two reserved definitions.
3. **Given** a reference allowing `ui_text`, **When** checked, **Then** it is refused with `REFERENCE_TYPES_INVALID`
   naming the five allowed kinds.
4. **Given** an existing schema using only the old kinds, **When** compiled, **Then** both schemas are byte for byte
   what they were.

---

### User Story 2 - An editor references a syllable or sentence in a gameplay document (Priority: P1)

An editor saves a gameplay document whose reference field names a syllable or sentence of the document's language.
The save checks it, stores the reference, and the served document carries its projection with an absolute audio URL.

**Why this priority**: This is the feature's purpose; usages and delete protection follow from stored references.

**Independent Test**: Through `/api/apps/:id/contents`, save a document with `{ type: "sentence", id }` and read it at
`/api/public/contents/:id`.

**Acceptance Scenarios**:

1. **Given** a sentence with a recording in the document's language, **When** the document is saved, **Then** the save
   succeeds and the public document holds `{ type: "sentence", id, text, audioUrl: "<base>/api/public/sentences/<id>/audio" }`.
2. **Given** a syllable without a recording, **When** referenced, **Then** its projection's `audioUrl` is null.
3. **Given** an id that names no syllable, **When** saved, **Then** 422 `CONTENT_INVALID` with `REFERENCE_NOT_FOUND`.
4. **Given** a sentence of another language, **When** saved, **Then** 422 with `REFERENCE_WRONG_LANGUAGE`.
5. **Given** a saved document referencing a sentence, **When** the sentence's text changes, **Then** the document's
   reference is listed as outdated (`changed`), and re-resolving stores the new text.

---

### User Story 3 - Games play the recordings (Priority: P1)

A game fetches the `audioUrl` from its resolved document, from its own origin, without credentials.

**Independent Test**: `GET /api/public/syllables/:id/audio` and `/api/public/sentences/:id/audio`.

**Acceptance Scenarios**:

1. **Given** a syllable with a recording, **When** fetched publicly, **Then** 200 with the bytes, the stored type,
   `Access-Control-Allow-Origin: *`, `Cache-Control: no-cache` and a strong ETag; a matching `If-None-Match` is 304.
2. **Given** a sentence without a recording or an unknown id, **When** fetched, **Then** 404.
3. **Given** a non-UUID id, **When** fetched, **Then** 400.

---

### User Story 4 - Usages and delete protection (Priority: P1)

Staff see where a syllable or sentence is used, and cannot delete one a live document references.

**Acceptance Scenarios**:

1. **Given** a live document referencing a syllable, **When** `GET /api/syllables/:id/usages` is called, **Then** it lists
   that document and the reference's path, and the library asset's `usedBy` names the app.
2. **Given** the same, **When** an editor deletes the syllable (REST or `library_delete_asset`), **Then** 409 `REFERENCED`
   with `contentCount` 1, and the syllable and its recording stay.
3. **Given** the document is deleted, **When** the syllable is deleted, **Then** 204.

---

### User Story 5 - MCP and asset sets (Priority: P2)

AI clients reading gameplay documents see the new kinds in tool outputs; the language asset set lists referenced
syllables and sentences.

**Acceptance Scenarios**:

1. **Given** a document with an outdated sentence reference, **When** `app_contents_get` is called, **Then** its
   `outdatedReferences` entry has `type: "sentence"` (the output schema accepts it).
2. **Given** a live document of a language referencing a sentence, **When** `GET /api/languages/:code/assets` is
   called, **Then** the set holds that sentence's key with type `sentence`.

### Edge Cases

- A reference to a sentence that is deleted between the projection and the write: the write's `FOR SHARE` lock finds it
  gone and the save is refused (as for phonics targets).
- A delete racing a save: the delete's `FOR UPDATE` lock and the save's `FOR SHARE` lock serialise them; one wins.
- A document mixing grapheme, word and sentence references: each kind is projected by its own owner in one save.
- A `ui_text` id put in a reference: refused at the definition (kind not allowed) and at the authoring schema (enum).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The definition format MUST accept `syllable` and `sentence` in a reference's `to`, in the canonical order
  `grapheme, word, sound, syllable, sentence`; other kinds stay refused (R-23).
- **FR-002**: The public schema MUST use two new reserved definitions, `cms-syllable` and `cms-sentence`
  (`{ type, id, text, audioUrl }`, open objects), appended after the existing four, which MUST NOT change (R-23, R-25).
- **FR-003**: A document save MUST project syllable and sentence references in the document's language, refuse a
  missing or other-language one as for other kinds, lock the referenced rows `FOR SHARE`, store one reference row with
  a fingerprint per reference, and serve the projection with absolute URLs (R-24, R-25).
- **FR-004**: The outdated-reference check, re-resolve, prepare and start-up adoption MUST treat the new kinds as the
  old ones (R-24).
- **FR-005**: `GET /api/public/syllables/{id}/audio` and `GET /api/public/sentences/{id}/audio` MUST serve the
  recording without credentials to any origin, with `Cache-Control: no-cache`, a strong ETag and 304; 400 for a
  non-UUID id; 404 for an unknown id or no recording (R-11).
- **FR-006**: Usages (REST, library detail and `usedBy`, MCP) MUST list live references to syllables and sentences, and
  their deletes MUST be refused with 409 `REFERENCED` while referenced (R-12). (Already implemented generically; this
  change makes it reachable and tests it.)
- **FR-007**: The language asset set MUST include syllables and sentences that live documents point at (R-28).
- **FR-008**: MCP tool schemas and descriptions that list reference kinds MUST list the five kinds (R-38).
- **FR-009**: `docs/openapi.yaml`, the DEVSPEC, PRD, TESTSPEC, `docs/mcp-tools.md`, `docs/language-asset-sets.md` and
  the game developer spec MUST describe the new kinds and routes. UI text is not a reference kind.

### Key Entities

- **Reference kind**: one of `grapheme`, `word`, `sound`, `syllable`, `sentence`.
- **Public syllable / sentence projection**: `{ type, id, text, audioUrl }`.
- **Reference row** (`app_content_references`): unchanged; `ref_type` now also `syllable` or `sentence`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A document referencing a syllable and a sentence saves, serves both projections and plays both
  recordings from the public URLs, with no credential (scenarios in US2 and US3 pass).
- **SC-002**: 100% of delete attempts on a referenced syllable or sentence are refused with `REFERENCED`.
- **SC-003**: Every existing compiled schema fixture is unchanged byte for byte.
- **SC-004**: The full gates pass (typecheck, lint, coverage ≥ 80%, build, `test:db`).

## Assumptions

- The web app's schema builder and content form will offer the new kinds in a separate pull request (`cl-cms-react-app`),
  using `GET /api/syllables?language=` and `GET /api/sentences?language=` to pick, and the existing signed-in audio routes
  to play.
- No database migration is needed.
- UI text references are out of scope (decision recorded above).
