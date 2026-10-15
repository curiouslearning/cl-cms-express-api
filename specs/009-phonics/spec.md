# Feature Specification: Phonics (graphemes, phonemes, sounds, words) with media

**Feature Branch**: `009-phonics`

**Created**: 2026-10-13

**Status**: Draft

**Input**: Orchestrator task: build Graphemes, Phonemes, Sounds (grapheme–phoneme correspondences) and Words with
media uploads, in mock and Postgres modes, plus a manually run Feed the Monster (FTM) seeder for local development.
The cross-project contract `contracts/graphemes-words-contract.md` (v1, shared with cl-cms-app feature 007, whose HTTP
client is already built against it) is authoritative for paths, methods, DTOs, status codes, storage keys and
seeding. Requirements beyond the contract: a GCS object-store driver for deployed environments, a base seed (English
a–z), the FTM seeder rules, Gherkin coverage of every route and status, and openapi.yaml for every route.

## Context

The CMS gains a phonics inventory per language: the written units (graphemes), the sounds of the language
(phonemes), which sound each grapheme makes (sounds, each holding an audio recording), and words built from ordered
sounds. Editors upload grapheme images and sound/word audio; the files are served only to signed-in users. Locally
files live on disk; deployed environments keep them in a Google Cloud Storage bucket. A developer can load the real
English Feed the Monster tiles and spelling words into the local database with one command.

## Clarifications

### Session 2026-10-13

Settled from the contract, the orchestrator's task, the constitution and the existing code.

- Q: How many FTM English spell words are there? → A: **80**: the distinct prompts of levels with
  `LevelType: "Word"` in `ftm_english.json` (25 levels, 125 puzzles). The orchestrator confirmed 80; an earlier
  expected count was wrong. The seeder seeds every distinct Word-level prompt and reports the count.
- Q: Is `audio/mp3` (how some browsers label `.mp3` files) accepted? → A: Yes, as an alias stored as `audio/mpeg`
  (orchestrator decision; contract updated).
- Q: `GET /api/graphemes|phonemes|words?language=xx` for a language that does not exist? → A: An empty list. Only
  writes check that the language exists (contract: "unknown language on create → 400").
- Q: Which error code for the other 400s that concern references in a body (a phoneme of another language, an
  unknown phoneme id, a segment sound of another language or unknown)? → A: `VALIDATION_ERROR` like the unknown
  language, with `details` naming the field, so the client handles every invalid reference the same way.
- Q: What changes a grapheme's `updatedAt`? → A: Its text, notes or image. Sound changes do not (the client versions
  sound audio URLs itself, app research R4). A word's `updatedAt` changes with its text, segments or audio.
- Q: Is an upload's type taken from the declared part type or sniffed from the bytes? → A: The declared type of the
  `file` part, after alias normalisation. Files are served with that type and `X-Content-Type-Options: nosniff`.
- Q: May a word use the same sound twice ("dad" = d·a·d)? → A: Yes. Segments are positions; a sound may repeat.
- Q: Where does a new sound go in its grapheme's order? → A: Last: `sortOrder` = highest existing + 1 (0 for the
  first). `PATCH` may set any integer ≥ 0; ties are ordered by creation time, then id.
- Q: Does the FTM seeder overwrite anything a developer changed? → A: No. It only adds what is missing: graphemes,
  phonemes and sounds by natural key, words by text, and audio only where the sound or word has none. A second run
  therefore changes nothing.
- Q: Is `FTM_SOURCE_DIR` a server variable? → A: No, only `db:seed:ftm` reads it. It is documented in env.README.md
  and listed commented out (no value) in `.env.example`, outside the server's variables.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manage phonemes (Priority: P1)

An editor lists, adds, renames and removes the phonemes of a language. Labels are unique per language
(case-sensitive); IPA is optional.

**Why this priority**: sounds and words reference phonemes; nothing else works without them.

**Independent Test**: through `/api/phonemes` only, with the base seed (English a–z).

**Acceptance Scenarios**:

1. **Given** the base seed, **When** a signed-in user lists English phonemes, **Then** 26 phonemes a–z come back
   sorted by label, each with `ipa: null`.
2. **Given** an editor, **When** they create `{languageCode:"en", label:"/k/", ipa:"k"}`, **Then** 201 with the
   phoneme and a `Location`; creating the same label again is 409; label "A" next to "a" is allowed.
3. **Given** an unknown language code, **When** an editor creates a phoneme, **Then** 400 `VALIDATION_ERROR`.
4. **Given** a phoneme used by a sound, **When** an editor deletes it, **Then** 409; an unused one → 204.
5. **Given** a contributor, **When** they create, update or delete a phoneme, **Then** 403; reads are allowed.

---

### User Story 2 - Manage graphemes and their sounds (Priority: P1)

An editor lists a language's graphemes with their sounds, adds and edits graphemes (text, notes), links a grapheme to
phonemes (sounds), reorders or relinks sounds, and removes graphemes or sounds that no word uses.

**Why this priority**: the core of the inventory and the base of words.

**Independent Test**: `/api/graphemes` and `/api/graphemes/{id}/sounds` with the base seed.

**Acceptance Scenarios**:

1. **Given** the base seed, **When** listing English graphemes, **Then** 26 graphemes a–z sorted by text, each with
   one sound whose phoneme label is the letter, `hasImage:false`, `hasAudio:false`.
2. **Given** an editor, **When** they create `{languageCode:"en", text:"sh"}`, **Then** 201 with `notes:""`, no
   sounds and a `Location`; a duplicate text → 409; a missing `language` query on list → 400.
3. **Given** a grapheme, **When** an editor adds a sound for a phoneme of the same language, **Then** 201 with
   `sortOrder` after the existing ones; the same phoneme again → 409; a phoneme of another language or unknown → 400.
4. **Given** a sound, **When** an editor patches `phonemeId` or `sortOrder`, **Then** the updated sound; the
   grapheme lists its sounds by `sortOrder`.
5. **Given** a grapheme whose sound is used in a word, **When** an editor deletes the grapheme or that sound,
   **Then** 409; otherwise 204 and the grapheme's sounds go with it.
6. **Given** a contributor, **When** they write, **Then** 403; anonymous callers get 401.

---

### User Story 3 - Build words from sounds (Priority: P2)

An editor creates a word with its text and an ordered list of sounds (segments), edits the text or replaces the
segments, and deletes words.

**Why this priority**: words are the end product the inventory serves, but depend on US1 and US2.

**Independent Test**: `/api/words` after creating segments from base-seed sounds.

**Acceptance Scenarios**:

1. **Given** the base seed, **When** an editor creates "cat" with the sounds of c, a, t, **Then** 201 with three
   segments (positions 0–2), each carrying the full sound, its phoneme and `graphemeText`.
2. **Given** a sound of another language or an unknown sound id in `segments`, **When** creating or patching,
   **Then** 400; a duplicate text in the language → 409; empty `segments` is allowed.
3. **Given** a word, **When** an editor patches `segments`, **Then** the whole list is replaced.
4. **Given** words, **When** listing for a language, **Then** they come back sorted by text.

---

### User Story 4 - Upload and serve images and audio (Priority: P2)

An editor uploads a grapheme image, a sound's audio and a word's audio, replaces them, and removes them. Signed-in
users fetch the files through authenticated routes.

**Why this priority**: media is what makes phonics content usable in games; it builds on US1–US3.

**Independent Test**: multipart `PUT`, then `GET` and `DELETE` on the three file routes.

**Acceptance Scenarios**:

1. **Given** an editor, **When** they `PUT` a PNG as `file` to `/api/graphemes/{id}/image`, **Then** 200 with the
   grapheme (`hasImage:true`); `GET` returns the bytes with `Content-Type: image/png` and
   `Cache-Control: private, no-cache`; an extra `?v=` query is ignored.
2. **Given** an image already stored as PNG, **When** a JPEG replaces it, **Then** the PNG object is deleted and the
   JPEG is stored under the `.jpg` key.
3. **Given** `audio/x-wav`, `audio/wave` or `audio/vnd.wave`, **When** uploaded as audio, **Then** it is stored and
   served as `audio/wav`; `video/webm` is stored as `audio/webm`.
4. **Given** a wrong type, **Then** 415; over 5 MB, **Then** 413; no `file` part, **Then** 400; a non-multipart
   body, **Then** 415.
5. **Given** no file, **When** `GET` or `DELETE`, **Then** 404 for `GET` and 204 for `DELETE` (idempotent).
6. **Given** a grapheme, sound or word with files, **When** it is deleted, **Then** its files are deleted too.

---

### User Story 5 - Seed English a–z and the FTM English content (Priority: P3)

A developer's database (and the mock) starts with English and its 26 letters. On demand, the developer loads every
FTM English tile with its audio and every spell word with its segments and audio.

**Why this priority**: development convenience; the API works without it.

**Independent Test**: `npm run db:seed`, then `npm run db:seed:ftm` twice against the local database.

**Acceptance Scenarios**:

1. **Given** an empty migrated database, **When** `db:seed` runs, **Then** English has graphemes a–z, each with one
   phoneme (label = the letter, ipa null) and one sound, and no files; a second run changes nothing.
2. **Given** a seeded database and the FTM English folder, **When** `db:seed:ftm` runs, **Then** every distinct
   `StoneText` exists as a grapheme with one phoneme and one sound (a–z reused, not duplicated), each sound has
   `audios/<tile>.mp3` when it exists, every distinct Word-level prompt exists as a word whose segments are its
   puzzle's `targetstones` in order, with `audios/<word>.mp3`; the command reports the counts and the missing audio.
3. **Given** the same command again, **Then** no row or object changes.
4. **Given** a missing source folder or JSON, a non-local `DATABASE_URL`, or no English language, **Then** the
   command fails with a clear message and changes nothing.

---

### User Story 6 - Keep files in Google Cloud Storage when deployed (Priority: P3)

An operator sets `OBJECT_STORE_DRIVER=gcs` and `GCS_CMS_BUCKET` so the API stores and serves files from a bucket
with Application Default Credentials; local development keeps the disk driver.

**Why this priority**: needed before uploads are used in a deployed environment; not for local work.

**Independent Test**: the driver's scenarios against a fake bucket client; configuration scenarios for the env.

**Acceptance Scenarios**:

1. **Given** `OBJECT_STORE_DRIVER=gcs` without `GCS_CMS_BUCKET`, **Then** the configuration is refused at start-up.
2. **Given** the GCS driver over a bucket, **Then** put, get (with content type), exists and idempotent delete behave
   like the local driver; a missing object reads as absent.
3. **Given** a deploy env file setting `OBJECT_STORE_DRIVER` and `GCS_CMS_BUCKET`, **Then** the deploy check accepts
   them.

### Edge Cases

- Text, label, notes and IPA are trimmed; an empty text or label after trimming is a 400; an empty IPA is `null`.
- Case-sensitive uniqueness: "A" and "a" may both exist in one language.
- Renaming a grapheme, phoneme or word to a taken value → 409; to its current value → 200.
- Unknown JSON fields in a body → 400 (strict schemas); `languageCode` cannot be patched.
- A malformed id or a percent-escape error in a path → 400; a well-formed unknown id → 404.
- Sound routes check that the sound belongs to the grapheme in the path (otherwise 404).
- Deleting a language that has graphemes, phonemes or words → 409.
- Files referenced by a row but missing in the store → `GET` 404.
- Concurrent deletes and references: a sound being referenced by a word that is created at the same moment it is
  deleted ends either with the word refused (400) or the delete refused (409), never a dangling segment.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The API MUST expose exactly the contract's routes, methods, DTOs and status codes (contract v1).
- **FR-002**: Reads MUST require a signed-in caller (session or bearer); writes, including file `PUT`/`DELETE`, MUST
  require `EDITOR_ROLES`. Errors MUST use the `{ error: { code, message, details? } }` envelope.
- **FR-003**: Grapheme text, phoneme label and word text MUST be unique per language, case-sensitively.
- **FR-004**: Lists MUST be sorted by text/label with the shared JavaScript `localeCompare` comparators, identically
  in mock and Postgres modes; a grapheme's sounds by `sortOrder` (ties: creation time, then id); a word's segments by
  position.
- **FR-005**: Creating anything for an unknown language MUST answer 400 `VALIDATION_ERROR` (through a
  "language exists" port).
- **FR-006**: A sound MUST link a grapheme and a phoneme of the same language; one sound per (grapheme, phoneme).
- **FR-007**: Word segments MUST reference sounds of graphemes of the word's language; they MAY repeat and MAY be
  empty. `PATCH` with `segments` replaces the whole list.
- **FR-008**: Deleting a phoneme used by a sound, or a sound (or a grapheme whose sound) used by a word segment, MUST
  answer 409. Deleting a grapheme deletes its sounds. Every delete removes the entity's stored files.
- **FR-009**: There MUST be no database foreign keys; the service enforces every reference rule identically in mock
  and Postgres modes, and Postgres writes that depend on another row's existence MUST be atomic with that check.
- **FR-010**: Uploads MUST use the multipart field `file`. Audio: `audio/mpeg`, `audio/wav`, `audio/ogg`,
  `audio/webm` (aliases `audio/x-wav`, `audio/wave`, `audio/vnd.wave` → `audio/wav`; `audio/mp3` → `audio/mpeg`; `video/webm` →
  `audio/webm`).
  Image: `image/png`, `image/jpeg`, `image/webp`. 5 MB each. Wrong type 415, too large 413, missing part 400.
- **FR-011**: Files MUST be stored under `graphemes/{graphemeId}/image.{ext}`,
  `graphemes/{graphemeId}/sounds/{soundId}/audio.{ext}` and `words/{wordId}/audio.{ext}` with a lower-case
  extension. Replacing a file MUST delete the old object when its key differs.
- **FR-012**: File `GET` routes MUST stream the bytes with the stored content type and
  `Cache-Control: private, no-cache`, and ignore unknown query parameters.
- **FR-013**: Upload responses: image → `Grapheme`, sound audio → `Sound`, word audio → `Word`;
  `PATCH /api/phonemes/{id}` → `Phoneme`.
- **FR-014**: Deleting a language with graphemes, phonemes or words MUST answer 409 (a port wired in `app.ts`).
- **FR-015**: The base seed (mock fixtures and `db:seed`) MUST contain English and its 26 letters a–z, each with one
  phoneme (label = letter, ipa null) and one sound, no files, with fixed UUIDs; seeding twice changes nothing.
- **FR-016**: `npm run db:seed:ftm` MUST: run only against a local Postgres database; read `FTM_SOURCE_DIR` (default
  `../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english`) containing `ftm_english.json` and
  `audios/*.mp3` and fail clearly when it is missing; create the tiles, sounds, audio and words described in US5,
  trimming whitespace in audio paths; reuse existing rows by natural key; be idempotent for rows and objects; and
  report its counts and the missing audio files. It is a named entry of the db command map, run with a
  `{ db, objects, env }` context.
- **FR-017**: `OBJECT_STORE_DRIVER` (`local` default | `gcs`) MUST select the object store for the server and the db
  scripts; `gcs` MUST require `GCS_CMS_BUCKET` and use Application Default Credentials (no key files).
- **FR-018**: `docs/openapi.yaml` MUST document every new route, including binary `GET` and multipart `PUT`, with
  `x-roles`, security and a 400 on every operation with a path parameter.
- **FR-019**: Env docs (`.env.example`, `env.README.md`), the env-docs test and `scripts/ci/check-deploy-env.sh` MUST
  list the new server variables.

### Key Entities

- **Grapheme**: language, text, notes, optional image (key + type), timestamps.
- **Phoneme**: language, label, optional IPA, timestamps.
- **Sound**: grapheme, phoneme, optional audio (key + type), sort order, timestamps.
- **Word**: language, text, optional audio, timestamps; **Word segment**: word, position, sound.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every contract route has Gherkin API scenarios, including 400/404/409/413/415 and role checks, passing
  on mocks (`npm test`) and on Postgres (`npm run test:db`).
- **SC-002**: The repository contract scenarios pass unchanged on the mock and on Postgres.
- **SC-003**: `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %) and `npm run test:db` pass at every
  task commit.
- **SC-004**: On the local database, `db:migrate && db:seed && db:seed:ftm` succeeds, a second `db:seed:ftm` changes
  nothing, and the running API lists English graphemes, serves a sound's audio and lists "cat" with segments c·a·t.
- **SC-005**: The cl-cms-app 007 HTTP client's paths, methods, field names and multipart field match the API.

## Assumptions

- Languages are the existing `languages` feature, keyed by code; English is `en`.
- The FTM source folder is read-only reference data from the POC repository; tests use a small fixture copy.
- Real GCS is never called in tests; the deploy env files keep the local driver until an environment opts in.
- Object deletes after a row delete are best effort: an orphaned object is harmless and never served.
