# Feature Specification: Create a language version from the library (API)

**Feature Branch**: `055-language-version-from-library` (from `origin/develop` at `cb51046`)

**Created**: 2026-12-22

**Status**: Decided; building. Written and clarified by the agent from the issue, its decision of 11 Dec 2026, the
living documents and the code. The clarify and analyze answers are the agent's, recorded below with their reasons.
One point the issue lists under "To decide" (how source items map to target items) is answered here with the
narrowest rule the library already defines, and is handed back to the product owner as an open question (see
"Open for the product owner").

**Input**: GitHub issue #55 in curiouslearning/cl-cms-express-api ("F7 · Create a language version from the
library"), roadmap Stage 2, **F7**. Decided on 11 Dec 2026 (George, in the issue): schema-driven content is the model
that stays; ZIP upload stays supported; a generated version is a draft only; only a build makes a pack version.
Depends on #53, whose parts are on `develop` (#114, #119, #120). The result reuses #120's drafts and proposed
documents (`app_content_drafts`), so a person accepts it before anything is served.

**Issue**: #55 in curiouslearning/cl-cms-express-api; the folder number matches it. This folder is the API part (create
and prefill, and the MCP tool); the web part ("new language version" flow) is in cl-cms-react-app, `specs/055-…`
there.

**Requirements touched**: new **R-57** (an editor creates a language version of a gameplay document from another
language's document, filled from the target language's library, as a draft, with every reference it cannot fill
listed by asset type); changed **R-24** (gameplay documents: a draft can also be generated), **R-38** (one more
gameplay data tool), **R-56** (a generated draft is a draft whoever asks for it, session included).

## How it works today, and what changes

Today a language version of a game's gameplay data is made by hand: an editor (or an AI client through MCP) creates a
document in the new language and writes all of it, picking every letter, sound, word, syllable and sentence from that
language's library; or a developer builds a language pack ZIP. Nothing starts from another language's document.

After this change an editor names a source document (one language's gameplay data of a game, for example "Levels" in
English), a target language and, optionally, a name. The CMS copies the source's live version for the schema version
(the active one unless another revision is named), and replaces each library reference in it with the target
language's matching item. The answer says how many references the document holds, how many were filled, and lists
every one it could not fill, with its place in the document, its kind and the source item's text, counted per asset
type. When every reference is filled, the filled document is checked like any save and stored as a **pending draft**
of the target language's document with that name (a proposed document when there is none). Nothing is served, and no
pack version exists, until a person accepts the draft (R-56) and a build makes a pack (#56). When something is missing,
nothing is stored: the list is what the language still needs. A dry run gives the same answer without storing.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Start a new language from another language's gameplay data (Priority: P1)

An editor wants Feed The Monster in French. The French library has the letters, sounds and words the English levels
use. They pick the English "Levels" document and French; the CMS writes the French document for them, as a draft they
review and accept.

**Why this priority**: it is the goal of F7: a new language version without a developer.

**Independent Test**: with a source document whose references all have a matching item in the target library, ask
for a language version; the answer lists nothing missing, a pending draft exists for the target language's document,
its references point at the target library's items, and the public document is not served.

**Acceptance Scenarios**:

1. **Given** an English document whose letters, sounds and words all match French library items, **When** an editor
   creates its French version, **Then** a pending draft (`source: "generated"`) of the French document with the same
   name is stored, each reference names the French item, the answer lists no missing reference, and it is created by
   the editor.
2. **Given** no French document with that name exists, **Then** the draft is a proposed document (no content row,
   never served, listed only with `proposed=true`, R-56).
3. **Given** a French document with that name exists, **Then** the draft is a draft of that document and supersedes
   its pending draft for the schema version; its served version does not change.
4. **Given** the editor is signed in with a session, **Then** the result is still a draft: generation never makes a
   live version.

### User Story 2 - See what the language is missing before anything is built (Priority: P1)

The Swahili library lacks two words and a syllable the English levels use. The editor asks for the Swahili version
and sees exactly what is missing, by asset type, so they can record or add it first.

**Why this priority**: acceptance criteria 2 and 3 of the issue ("every reference it cannot fill is listed"; "before a
build, the page shows what the language is missing, by asset type").

**Independent Test**: with a source document whose references are partly missing from the target library, ask for a
language version; the answer lists each missing reference (path, kind, source id, source text), counts them per kind,
says it is not ready, and nothing is stored.

**Acceptance Scenarios**:

1. **Given** references with no matching item in the target library, **When** a language version is asked for,
   **Then** the answer lists each of them with its JSON Pointer, kind, source item id and source text, counts the
   missing references per kind (grapheme, word, sound, syllable, sentence), says `ready: false`, and stores nothing.
2. **Given** `dryRun: true`, **When** everything would be filled, **Then** the same answer is given with
   `ready: true` and nothing is stored.

### User Story 3 - Choose the target item for a reference the CMS cannot match (Priority: P2)

Some letters have no same-key letter in the target language (another script). The editor, or an AI client applying
the designer's own rules, names the target item for each such source item.

**Why this priority**: without it a language in another script can never be generated; the CMS does not decide which
letter "sounds closest" (an open question of the issue), the person or client does.

**Independent Test**: give a choice for a source item that has no match; the reference is filled with the chosen item;
a choice naming an item of another language is refused as the save would refuse it.

**Acceptance Scenarios**:

1. **Given** a choice `{ type, sourceId, targetId }`, **When** a language version is asked for, **Then** every
   reference to that source item is filled with the chosen target item, whether or not a match exists.
2. **Given** a choice naming an item that is not in the target language, **When** everything else is filled, **Then**
   422 `CONTENT_INVALID` (as a save answers) and nothing is stored.

### User Story 4 - An AI client does the same through MCP (Priority: P2)

An AI assistant with an `edit` token creates the French version through an MCP tool and reports what is missing.

**Independent Test**: call `app_contents_copy_to_language`; the result matches the REST answer and the draft
waits for a person.

### Edge Cases

- The target language is the source document's own language: 400.
- The target language does not exist: 400 (as a create).
- The source document has no live version for the schema version (unversioned, or only drafts; a proposed document):
  409 `CONTENT_VERSION_MISSING` for a document, 404 for a proposed document (it is not a document of the app, R-56).
- The source document has no references: the copy is the draft (nothing to fill).
- A source item that no longer exists in the source library cannot be matched: it is listed as missing with no text.
- A name another proposed document already has in the target language: the existing proposed document gets the draft
  (the same document, superseding its pending draft).
- A legacy app (no schema versions): 409 `CONTENT_VERSION_MISSING` (there is no version to copy).
- The ZIP upload of a language pack is unchanged (decided 11 Dec 2026).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `POST /api/apps/:id/contents/:contentId/language-version` (editor roles; session or bearer token)
  MUST take `{ langCode, name?, schemaRevision?, dryRun?, choices? }` and copy the source document's live version for
  the schema revision (default the active one).
- **FR-002**: Each library reference of the copy MUST be filled with the target language's item of the same kind whose
  library key has the same slug (`<target>.<type>.<slug>` for `<source>.<type>.<slug>`); a sound with the target
  language's sound of the same-key letter and the same-key phoneme. A choice for a source item overrides the match.
  Every other reference MUST be listed as missing.
- **FR-003**: The answer MUST give the source content and version, the target language, name, schema revision and
  version, the number of references and of filled ones, the missing references (path, type, source id, source text),
  the missing count per reference kind, `ready` (nothing missing) and `dryRun`, and the stored document (`content`)
  or null.
- **FR-004**: When nothing is missing and it is not a dry run, the filled document MUST be checked as any save is
  (schema, references in the target language) and stored as a pending draft with `source: "generated"`, created by
  the caller, for the target language's document of that name (a proposed document when there is none); 201. Any
  other answer is 200 and stores nothing.
- **FR-005**: A generated draft MUST be a draft for every caller (session included); it follows every rule of R-56
  (never live or served until accepted, one pending draft per document and schema version).
- **FR-006**: MCP `app_contents_copy_to_language` (edit permission) MUST do the same, with the same inputs and
  answer.
- **FR-007**: No external AI service and no new dependency; the fill is deterministic from the library.
- **FR-008**: The OpenAPI document, `docs/mcp-tools.md` and the living documents MUST describe the above.
- **FR-009** (review): A key with a collision suffix (`-2`, `-3`, … given by creation order) on either side, or a slug
  several live target items share, MUST NOT be matched by itself: the reference is listed in `needsChoice` with the
  candidates (target items of the type whose slug without its suffix is the same, by key, with their texts), and only a
  choice fills it. `ready` means nothing is missing and nothing needs a choice.
- **FR-010** (review): The answer MUST list every filled reference in `matched` (path, type, source and target ids,
  source and target texts, whether it was chosen), so a reviewer can check each pairing.
- **FR-011** (review): The answer MUST name the target document's draft waiting for review for the revision in
  `pendingDraft` (id, who wrote it, when, its source), dry run included, and a stored draft's answer MUST give the draft
  it superseded in `supersededDraftId`.
- **FR-012** (review): A 201 for a proposed document MUST set `Location` to its draft's address
  (`…?draft=true&schemaRevision=<n>`).
- **FR-013** (review): A sound's text MUST hold one pair of slashes around its phoneme, whatever the phoneme's text; a
  retired item MUST NOT be matched; the registry is read once per language and the sounds once per language.
- **FR-014** (review): A content's draft summaries (`drafts[]`) MUST carry their `source`.
- **FR-015** (review): An MCP tool name MUST stay readable in the log lines however long it is.

### Key Entities

- **Language version result** (an answer, not stored): source ids, target, counts, missing references, per-kind
  counts, `ready`, `dryRun`, and the content with its new draft.
- **Draft** (#120's `app_content_drafts`, unchanged): its `source` gains the value `generated`. No migration (the
  column is text).

## Success Criteria *(mandatory)*

- **SC-001**: An editor creates a target language's gameplay data from a source document in one request, and nothing
  of it is served until a person accepts the draft.
- **SC-002**: Every reference the CMS cannot fill is listed, with the count per asset type, before anything is stored.
- **SC-003**: The MCP tool answers what the REST route answers for the same inputs.

## Assumptions

- "Source language version" in the issue is a source gameplay document (one language's data of a game); the target
  keeps the source's name unless another is given.
- "No pack version exists until a build (#56)": generation writes no content item and no manifest; nothing here
  changes builds or uploads.
- Generation's draft is attributed to the caller (`createdBy`), like any draft; the web app shows who wrote it.
- The design canvas the issue links to was not readable (org sign-in); the web part lists what it could change.

## Clarifications

### Session 2026-12-22 (answered by the agent)

- Q: How are source items mapped to target items (issue, "To decide")? → A: by the library's own identity, the stable
  key (R-10, DEVSPEC 14.2: assigned once from the text at creation, never rewritten). A target item matches when it
  has the source item's type and slug. This is what seeding a language from the template (R-08) gives words and
  sentences (the seeded copy keeps the English slug while its text is translated), and what letters, phonemes and
  syllables written the same way give. Sounds match through their letter and phoneme. Anything else is listed as
  missing, and the caller may choose the target item (User Story 3), which is how a designer's "closest sound" rule
  is applied without the CMS deciding it. Handed back to the owner as an open question.
- Q: A draft must pass the reference check (R-56); what of references that cannot be filled? → A: nothing is stored
  until every reference is filled or chosen; the answer lists them. Storing a draft with source-language references
  would break R-56's "checked like any save", and dropping them would break the schema.
- Q: Are missing items added to the recording worklist (#41) automatically? → A: no; #41 is not built, and the answer
  already lists them by kind. Out of scope.
- Q: Is starting from an empty journey offered? → A: no; a source document is required. Out of scope.
- Q: Does a session's generation make a live version? → A: no. The decision of 11 Dec 2026 says a generated version is
  a draft only.
- Q: Who may call it? → A: the editor roles (`admin`, `user`), with a session or an `edit` token, like a document
  create; contributors 403. Accepting stays session-only (R-56).
- Q: Does generation use an AI model? → A: no (FR-007); the instructions of this build forbid adding one without the
  owner's decision.
- Q: What is the draft's `basedOnVersionId`? → A: the target document's live version for the schema version when it
  has one, else null, as for a token's draft (#120). The source is named in the answer, not stored.

### Analyze (answered by the agent)

- Q: Does the new `source` value need a migration? → A: no; `app_content_drafts.source` is text. The OpenAPI enum and
  the TypeScript union gain `generated`.
- Q: A choice that names a source item the document does not reference? → A: ignored; it changes nothing.
- Q: Where does matching live, given features may not import each other? → A: a port of the apps service
  (`matchReferences`), implemented in the library feature (it owns the registry and its keys) with a phonics port for
  sounds, wired in `src/app.ts`.

### Review (APPROVE WITH NITS, 2026-12-22)

Two medium and six low findings, each its own task (T008 to T014), then the living documents (T015 to T017). The
draft source in the summaries is added to the API (T014) so the web can say truthfully who wrote a draft. Retired
registry rows are still dropped in memory, as the library's read service does; a live-only query is a follow-up.

## Open for the product owner

- The mapping rule (same library key, plus the caller's choices) is the agent's answer to the issue's first "To
  decide". If the owner wants the CMS itself to map letters by closest sound, that replaces `matchReferences` only.
- Matching by key slug can still pair look-alike words whose texts were changed after the keys were made. The answer
  now lists every pairing (`matched`) for the reviewer, and a key with a collision suffix (or a slug several target
  items share) is never matched by itself (`needsChoice`): is that the rule the owner wants?
- A picker for choices on the web page, and a "create anyway" that stores a partial version, are not built.
