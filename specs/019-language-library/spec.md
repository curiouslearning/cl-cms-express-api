# Feature Specification: Per-language asset repository (language library)

**Feature Branch**: `019-language-library`

**Created**: 2026-11-06

**Status**: Draft

**Jira**: [CLT-121](https://curiouslearning.atlassian.net/browse/CLT-121)

**Input**: CLT-121 "[CMS] F2 · Per-language asset repository (language library)": one central store per language
for letters, phonemes, syllables, words and sentences, independent of any game; serves A2 (a repository of assets per
language: letters and letter-sound audio, phonemes, a word set of 500-1,000 words with audio, simple sentences with
audio, UI audio) and A4 (upload or record new assets and have them land in that language's repository, not inside a
game). Builds on `specs/009-phonics` and `specs/011-public-phonics-audio`. Decisions D1-D7 were taken by the
orchestrator before this spec and are recorded in [research.md](research.md).

## Overview

Today a language already owns graphemes, phonemes, grapheme-sound audio and words (spec 009), referenced by game
contents (spec 017). This feature turns those into one **language library**: it adds **syllables** and **sentences**
(each with optional audio), gives every library asset a registry row with a stable human key, adds a unified read API
for a library screen (per-type listing with paging and filters, per-type counts, "used by" per asset), and adds
immutable **repository snapshots** whose id a game build can record as provenance (consumed later by CLT-138).
The existing phonics routes keep working unchanged (additive fields only).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse a language's library (Priority: P1)

A content editor opens a language's library and sees tabs for letters (graphemes), phonemes, syllables, words and
sentences, each with a count, a searchable and pageable list, and a filter for "audio missing" or "audio linked".

**Why this priority**: it is the screen the whole epic (A2, A4) hangs on; everything else adds assets to it or
explains them.

**Independent Test**: seed a language with graphemes, phonemes and words, some with audio; call the summary and list
endpoints; counts, paging and the audio filter match, and every asset has a stable key.

**Acceptance Scenarios**:

1. **Given** a language with 3 graphemes, 2 phonemes and 5 words (2 with audio), **When** a signed-in user reads its
   summary, **Then** the counts per type are 3, 2, 0, 5, 0, with the number lacking audio for each, and the latest
   snapshot id is `null`.
2. **Given** the same language, **When** the user lists `type=word&audio=missing`, **Then** only the 3 words without
   audio come back, with `total` 3, in text order.
3. **Given** 120 words, **When** the user lists `type=word&limit=50&offset=100`, **Then** 20 items come back and
   `total` is 120.
4. **Given** a word that is created through the existing `POST /api/words`, **When** the library is read next,
   **Then** it appears with the key `<lang>.word.<slug of its text>`.
5. **Given** a word whose text is edited, **When** the library is read, **Then** its key and registry id are unchanged.
6. **Given** a text search `q=kit`, **When** listing words, **Then** only words whose text contains "kit"
   (case-insensitive) come back.
7. **Given** a grapheme with two sounds, one with audio, **When** the library lists graphemes, **Then** its audio
   state is `missing` and it reports `soundsWithAudio` 1 of `soundsTotal` 2 (linked only when every sound has audio).

---

### User Story 2 - Keep syllables and sentences in the library (Priority: P1)

An editor adds syllables and sentences to a language, each with optional audio, exactly as they add words: create,
edit, delete, upload, replace or remove audio. Words gain a meaning (`gloss`) and tags.

**Why this priority**: the data-model acceptance criterion of CLT-121 and what A2/A4 need to land audio in the
language's repository.

**Independent Test**: create a syllable and a sentence, upload audio to each, list them in the library.

**Acceptance Scenarios**:

1. **Given** a language, **When** an editor creates syllable "ba", **Then** 201 with a `Location`, `hasAudio` false,
   and it is in the library under `<lang>.syllable.ba`.
2. **Given** that syllable, **When** the editor uploads an `audio/mpeg` file with `PUT /api/syllables/{id}/audio`,
   **Then** the answer has `hasAudio` true; `GET .../audio` returns the bytes; `DELETE .../audio` makes it 204 and
   `hasAudio` false again.
3. **Given** syllable "ba" exists, **When** an editor creates "ba" again in the same language, **Then** 409.
4. **Given** the same text "ba" in another language, **When** created there, **Then** 201 (keys are per language).
5. **Given** a sentence with a `gloss` (translation), **When** an editor creates, edits and deletes it, **Then** the
   gloss round-trips, and deleting removes its audio file too.
6. **Given** a contributor (non-editor) token, **When** it writes a syllable or sentence, **Then** 403; reading is
   allowed.
7. **Given** `PATCH /api/words/{id}` with `gloss` and `tags`, **When** read back, **Then** they round-trip; words
   created before this feature have `gloss` null and `tags` `[]`.
8. **Given** an upload that is not accepted audio, empty, or over the limit, **When** sent to a syllable or sentence,
   **Then** 415, 400 and 413 as for words.

---

### User Story 3 - See where an asset is used (Priority: P2)

An editor opens an asset's detail and sees which games (apps) and which contents inside them reference it, and can
filter the list to assets used by one app, by any app, or by none.

**Why this priority**: prevents breaking a game by editing or deleting a shared asset; the ticket's "Used by".

**Independent Test**: with a seeded content that references a word, the word's detail lists that app and content
path; `usedBy=none` excludes it.

**Acceptance Scenarios**:

1. **Given** an FTM content whose level references word W, **When** W's library detail is read, **Then** `usedBy`
   lists the app, the content (name, language, active schema or not) and the JSON path of each reference.
2. **Given** a phoneme P used by sounds that a content references, **When** its detail is read, **Then** the usages
   of those sounds appear (a phoneme is used through its sounds).
3. **Given** assets some of which are referenced, **When** listing with `usedBy=<appId>`, `usedBy=any` or
   `usedBy=none`, **Then** each filter returns exactly the matching assets, and every list item carries its
   `usedByApps`.
4. **Given** a syllable or sentence, **When** its usages are read, **Then** the list is empty today (no schema
   reference kind exists for them yet), through the same ports, with no error.
5. **Given** a library asset referenced by a content, **When** deleting it through its own route, **Then** the
   existing 409 `REFERENCED` still applies (syllables and sentences included).

---

### User Story 4 - Snapshot the library (Priority: P2)

An editor (or, later, the build pipeline) creates a snapshot of a language's library. A snapshot has an id like
`sw-2026-11-06.1`, is immutable, and records every asset's registry id with a content and an audio fingerprint at
that moment. A game build can store the id as provenance.

**Why this priority**: the ticket's "repository snapshot id", consumed by CLT-138 build provenance.

**Independent Test**: create a snapshot, change a word's audio, create another; ids differ, items differ, the first
is unchanged when read again.

**Acceptance Scenarios**:

1. **Given** a language with assets, **When** an editor `POST /api/library/snapshots`, **Then** 201 and an id
   `<lang>-<YYYY-MM-DD>.1` (UTC date), with one item per asset: registry id, type, key, text, content fingerprint,
   audio fingerprint (null without audio).
2. **Given** a snapshot exists today and the library has changed, **When** another is created, **Then** its id ends
   `.2`; **Given** nothing changed since the latest, **Then** 200 returns that latest snapshot unchanged.
3. **Given** a snapshot, **When** assets are edited, re-recorded or deleted, **Then** reading the snapshot gives the
   same items as before.
4. **Given** a language, **When** `GET /api/library/snapshots/latest?language=sw`, **Then** the newest snapshot (404
   when none); the summary carries its id as `latestSnapshotId`.
5. **Given** a contributor token, **When** it creates a snapshot, **Then** 403.
6. **Given** an unknown language, **When** a snapshot is created, **Then** 400 on `languageCode`.

---

### User Story 5 - Compose a syllable from sounds (Priority: P3)

An editor optionally records a syllable's ordered sounds (grapheme-phoneme pairs), as words do with segments.

**Why this priority**: useful structure, not required by A2/A4. Separable: dropping it leaves the rest intact
(see open question Q3 in research.md).

**Independent Test**: create a syllable with `segments`, read it back with each segment's grapheme text and phoneme;
a sound used by a syllable cannot be deleted.

**Acceptance Scenarios**:

1. **Given** sounds of the language, **When** an editor creates a syllable with `segments` (sound ids, in order),
   **Then** they come back ordered with the sound's grapheme text and phoneme; omitted `segments` means none.
2. **Given** a segment that is not a sound of the syllable's language, **When** creating, **Then** 400 naming
   `segments[i]`.
3. **Given** a sound used by a syllable, **When** its sound, grapheme or phoneme is deleted, **Then** 409 naming the
   syllable use, as for words.

---

### Edge Cases

- Keys: two texts that slug the same (for example "A" and "a", which phonics allows) get `-2`, `-3` suffixes; a key is
  never rewritten after assignment; a deleted asset's key is not reused (its registry row stays, marked retired).
- Text with no letters or digits after slugging gets a key from a short hash of the text.
- A phonics write made by an older API image during a rolling deploy has no registry row: the next library read
  registers it (reconcile), so a missing registry row never shows as a missing asset.
- Deleting a word, grapheme or phoneme retires its registry row; snapshots that listed it still read fine.
- Phonemes carry no audio of their own (audio belongs to grapheme sounds): see the audio-state rule in FR-007.
- A language with no assets: counts are all zero, lists empty, a snapshot has zero items.
- `limit` above 200, `offset` negative, an unknown `type`, `audio` or `usedBy` value, or a malformed UUID: 400.
- Two snapshots created at the same moment for one language and day get distinct sequence numbers.
- Deleting a language that has syllables, sentences or registry rows is refused like one with words.
- Audio replaced with identical bytes: still counts as the same fingerprint (byte hash), so a snapshot dedupes.

## Requirements *(mandatory)*

### Functional Requirements

**Data model**

- **FR-001**: The system MUST store syllables (`text`, optional audio) and sentences (`text`, optional `gloss`,
  optional audio) per language, unique by text within a language, independent of any game.
- **FR-002**: Words MUST gain an optional `gloss` and a `tags` list; existing words read as `gloss` null, `tags` `[]`.
- **FR-003**: The system MUST keep a registry with one row per library asset (grapheme, phoneme, syllable, word,
  sentence), sharing the asset's id, with the language, the type, a stable human key `<lang>.<type>.<slug>` unique per
  language, and timestamps; the key never changes when the text changes; deleting an asset retires its row.
- **FR-004**: A migration MUST create the registry and backfill rows for every existing grapheme, phoneme and word,
  with a working down; it MUST be safe to re-run.
- **FR-005**: A syllable MAY have an ordered composition of sounds (grapheme-phoneme pairs), validated against the
  language, and a sound used by a syllable MUST NOT be deletable (US5).

**Existing phonics API**

- **FR-006**: Every existing phonics route (`/api/graphemes`, `/api/phonemes`, `/api/words`, public audio) MUST keep
  its behaviour; changes are additive fields on `Word` and optional body fields on word writes.

**Library read API**

- **FR-007**: `GET /api/library/assets` MUST list one asset type of one language with `limit`/`offset`, `q` text
  search, `tag` (words), `audio=missing|linked`, `usedBy=<appId>|any|none`, `sort=text|updatedAt`, returning
  `total`. Audio state: syllables, sentences and words are `linked` iff they have audio; a grapheme is `linked` iff
  it has at least one sound and every sound has audio; a phoneme is `linked` iff at least one sound that uses it has
  audio (derived, since phonemes store no audio).
- **FR-008**: `GET /api/library/summary` MUST return per-type totals, per-type counts lacking audio and the language's
  latest snapshot id (or null).
- **FR-009**: `GET /api/library/assets/{id}` MUST return the asset's detail (summary fields plus per-type detail:
  a grapheme's sounds with their audio state, a word's or syllable's segments) and `usedBy`; `GET
  /api/library/assets/{id}/usages` the raw usages.
- **FR-010**: "Used by" MUST be derived from the live content references of the apps feature through a port, grouped
  by app and content with each reference path; for a phoneme through its sounds; for syllables and sentences through
  the same port (empty until a reference kind exists).
- **FR-011**: Reading the library MUST register any phonics asset that lacks a registry row, and retire registry rows
  whose asset is gone (reconcile), without changing any existing key.

**Syllable and sentence API**

- **FR-012**: `/api/syllables` and `/api/sentences` MUST mirror `/api/words`: list by `?language=`, get, create (201 +
  `Location`), patch, delete (204), `GET /:id/usages`, `PUT|GET|DELETE /:id/audio` with the same media rules
  (accepted types, 5 MB, empty file, replace in place, delete removes the object).
- **FR-013**: Writes on syllables, sentences and snapshots MUST require an editor role (`EDITOR_ROLES`); reads need a
  signed-in credential.
- **FR-014**: Deleting a syllable or sentence referenced by a live content MUST be refused with 409 `REFERENCED`.
- **FR-015**: Unknown language on create MUST be 400 on `languageCode`; duplicate text 409; malformed ids 400.

**Snapshots**

- **FR-016**: `POST /api/library/snapshots {languageCode}` MUST create an immutable snapshot with id
  `<languageCode>-<YYYY-MM-DD>.<n>` (UTC day, `n` counting from 1 per language and day), recording for each asset its
  registry id, type, key, text, a content fingerprint and an audio fingerprint (SHA-256 of the stored audio bytes; null
  without audio); when the library is identical to the language's latest snapshot, it MUST answer 200 with that
  snapshot and create nothing.
- **FR-017**: `GET /api/library/snapshots/{id}`, `GET /api/library/snapshots/latest?language=` and `GET
  /api/library/snapshots?language=` (newest first, paged) MUST read snapshots; they never change.
- **FR-018**: No scheduled job creates snapshots; CLT-138 creates per-build snapshots by calling the same endpoint.

**Cross-cutting**

- **FR-019**: Every new or changed endpoint MUST be documented in `docs/openapi.yaml` with `x-roles` and 400
  responses, and match the mounted routes (the contract test).
- **FR-020**: Migrations are expand-only (nullable or new), each with its `drizzle/down/<tag>.sql` and a round-trip.
- **FR-021**: Both repositories (mock and Postgres) MUST pass one contract; the language delete guard MUST count the
  new tables.

### Out of scope (other tickets; not built, not blocked)

Review state / assign for review (CLT-126); audio versions and replace-audio history (CLT-123); UI text assets
(CLT-124, the registry's type list is open to a `ui` type later); AI check (F19); MCP tools (CLT-128); recording
worklist (CLT-125); spreadsheet import; adding `syllable`/`sentence` as game content reference kinds in the schema
builder (apps feature, spec 017); public no-credential audio routes for syllables and sentences (Q5); the library
frontend (`cl-cms-react-app`, separate spec); a retired-language state (CLT-122, see Assumptions).

### Key Entities

- **Library asset**: a registry row (id shared with its source row, language, type, key, retired time).
- **Syllable**, **Sentence**: new per-language rows with optional audio; **Word**: gains gloss, tags.
- **Snapshot** and **snapshot item**: an immutable record of a language's library at a moment.

## Success Criteria *(mandatory)*

- **SC-001**: A library of 1,000 words plus 500 other assets in one language lists any page in under 1 s on the
  development database, and the summary in under 1 s.
- **SC-002**: Every existing phonics scenario passes unchanged except exact-shape ones that gain `gloss`/`tags`.
- **SC-003**: Every asset of every type in a language has a unique, stable key; a text edit never changes it.
- **SC-004**: A snapshot taken twice with no change returns the same id; any content or audio change gives a new id.
- **SC-005**: The migration round-trips (up, down, up) on an empty and on a seeded database, and the backfill leaves
  one registry row per existing asset.
- **SC-006**: `npm run typecheck`, `npm run lint`, `npm run test:coverage` (80%), `npm run test:db`, `npm run build`
  pass at every task commit.

## Assumptions

- Syllable and sentence audio is played in the CMS through signed-in `GET .../audio`; no public audio route yet (Q5).
- Language existence uses the existing `languageExists` port. CLT-122 (a "retired" language state, this ticket's
  blocker) is a real dependency only for refusing writes into retired languages: when it lands, the port that
  `app.ts` passes can refuse them, with no change here. Nothing in this feature needs it to be merged first.
- Libraries stay within a few thousand assets per language, so list filtering and sorting happen in the service over
  one language's rows (Complexity Tracking in plan.md).
- The library frontend consumes [contracts/language-library-contract.md](contracts/language-library-contract.md).
- Jira: CLT-121 acceptance criteria all map to FR above; "Library UI" is the frontend's, supported by FR-007 to FR-011.
