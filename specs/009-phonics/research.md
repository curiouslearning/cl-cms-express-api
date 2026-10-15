# Research: Phonics (009)

## R1. One feature, one repository port

**Decision**: one feature folder `src/features/phonics/` with one repository port, `PhonicsRepository`, covering the
five tables. **Why**: the contract names one feature; the reference rules (a sound needs its grapheme and phoneme, a
segment needs its sound) cross the four entities, and Postgres must check and write them in one transaction (R3). Four
ports would need a cross-port transaction mechanism. **Rejected**: one repository per entity (no shared transaction).

## R2. Ids and fixed seed ids

**Decision**: ids are application-generated UUID strings (`randomUUID()` in the service). Base-seed ids are fixed,
readable valid UUIDs: grapheme of the n-th letter `10000000-0000-4000-8000-0000000000NN`, its phoneme `20000000-…NN`,
its sound `30000000-…NN` (NN = 01…26, decimal). FTM rows that do not exist yet get name-based UUIDs (SHA-1, version
5 layout, R8), so the ids are also stable across databases. **Why**: API scenarios can address fixture rows by id;
seeding is idempotent through `ON CONFLICT DO NOTHING`.

## R3. Reference rules without foreign keys (atomicity)

**Decision**: the service checks every reference (language, phoneme language, segment sound language) and maps
outcomes to 400/404/409. The repository makes each write atomic with the existence of the rows it depends on, and
each delete atomic with "nothing references me", returning outcomes (`'taken'`, `'missing'`, `'in-use'`,
`'not-found'`) instead of throwing:

- Postgres: one transaction per write. A write that references rows locks them `FOR SHARE` (a sound insert locks its
  grapheme and phoneme; a word insert/update locks its sounds); a guarded delete locks its row `FOR UPDATE` and only
  then counts referencing rows. Under READ COMMITTED a racing reference either waits and then sees the row gone
  (`'missing'`), or the delete waits and then sees the reference (`'in-use'`). Unique violations are prevented with
  `ON CONFLICT DO NOTHING` on insert and reported as `'taken'` on update (SQLSTATE 23505 caught in the repository).
- Mock: single-threaded JavaScript; each method is synchronous inside one tick, so it is atomic by construction.

**Rejected**: database foreign keys (008 design: none); check-then-write in the service only (races leave dangling
segments).

## R4. Unknown language and other invalid references → `VALIDATION_ERROR`

**Decision**: a new shared `ValidationError` (`AppError`, 400, `VALIDATION_ERROR`) carries `details` (a list of
`{ path, message }`), and the error handler includes `details` for any `AppError` that has them. **Why**: the contract
requires `VALIDATION_ERROR` for an unknown language; the same code for other invalid body references keeps client
handling uniform. Existing errors are unchanged (they have no details).

## R5. Uploads

**Decision**: `PUT` routes reuse `parseMultipart` with a single accepted field `file` limited to 5 MB (413 above; 415
for a non-multipart body; 400 for any other file field or a missing `file`). The declared part type is normalised
(`audio/x-wav|audio/wave|audio/vnd.wave` → `audio/wav`; `audio/mp3` → `audio/mpeg`; for audio `video/webm` →
`audio/webm`), checked against the
allowed list (415), and maps to the key extension (`mp3`, `wav`, `ogg`, `webm`, `png`, `jpg`, `webp`). Parameters
in the part type (`audio/webm;codecs=opus`) are ignored for the check. The file is moved into the store with
`putFile`, then the row is updated; if the row vanished meanwhile, the new object is deleted and the answer is 404.
After a successful replace the old key is deleted when it differs. The limit is configurable for tests through
`AppDeps.uploadLimits.media` (default 5 MB).

**Rejected**: magic-number sniffing (webp/wav need 12 bytes, mp3 has several framings; files are served with the
stored type and `nosniff`, so a mislabelled file cannot be executed).

## R6. Serving files

**Decision**: `GET` answers the bytes from the object store with `Content-Type` = stored type and
`Cache-Control: private, no-cache` (revalidate every time; the client also appends `?v=`). Query parameters are not
parsed on these routes. No row file or a missing object → 404. Files are read whole: the 5 MB limit keeps them small,
and `ObjectStore.get` returns bytes (no streaming API exists in the port).

## R7. GCS driver

**Decision**: `@google-cloud/storage` 8.3.0 (pinned; 8.2.0 pulls gaxios 6 with a moderate `uuid` advisory, 8.3.0 moves to gaxios 7 and
`npm audit --omit=dev` reports 0; pure JavaScript, no install scripts; checked by
the install guard). `createGcsObjectStore(bucket)` takes a narrow `GcsBucket` port (`file(name)` with `save`,
`download`, `getMetadata`, `exists`, `delete`) so scenarios use an in-memory fake; `openGcsBucket(name)` imports the
library lazily (`await import(...)`) and returns `new Storage().bucket(name)` with Application Default Credentials.
`putFile` pipes a `createReadStream` of the temporary file into `file.createWriteStream({ contentType,
resumable: false })`, so an upload is never held whole; `putBytes` uses `save`. `get` reads the
metadata (content type) then downloads; a 404 from either reads as absent. `delete` uses `ignoreNotFound`.
Configuration: `OBJECT_STORE_DRIVER` (`local` | `gcs`, default `local`) and `GCS_CMS_BUCKET` (required for `gcs`),
parsed in `loadEnv` and in `loadObjectStoreConfig` for the db scripts. Seed blobs (content-item fixtures) are written
only by the local driver.

**Rejected**: an HTTP client against the JSON API by hand (auth with ADC, retries and resumable semantics are
non-trivial); key files (forbidden by the contract).

## R8. FTM seeder

**Decision**: `seedFtm({ repository, objects, languageExists, sourceDir, now })` in the phonics feature, independent
of Postgres (tested against the mock repository with a small fixture copy in `__tests__/fixtures/ftm/`), registered
in the db command map as `seed:ftm`, whose entries now receive a `{ db, objects, env }` context. The command builds the
Postgres phonics repository from `db`, the language check from the Postgres languages repository, and the object
store from the same configuration as the server (`OBJECT_STORE_DRIVER`, `OBJECT_STORE_DIR`, `GCS_CMS_BUCKET`).

Rules: tiles = distinct `StoneText` of all target and foil stones of all levels, in first-seen order; each tile gets
grapheme (en, text), phoneme (en, label = text, ipa null) and their sound, reusing existing rows by natural key
(so base-seed a–z are reused); audio = `audios/<tile>.mp3` when the file exists and the sound has no audio. Words =
distinct `prompt.PromptText` (trimmed) of puzzles in levels whose `LevelMeta.LevelType === "Word"`, first occurrence
wins; segments = that puzzle's `targetstones` mapped to the tile sounds; audio = the `PromptAudio` file name (trimmed)
under `audios/`, falling back to `audios/<word>.mp3`, attached only when the word has none. Existing words are left
as they are. Output: counts of tiles, words, attached audio (new vs already present) and the list of missing audio.

English data today: 150 levels, 88 tiles (only `q` lacks an mp3), 80 distinct Word prompts (confirmed by the
orchestrator; see spec Clarifications).

## R9. `FTM_SOURCE_DIR` documentation

**Decision**: script-only variable, parsed with Zod by the seeder; documented in env.README.md and listed commented
out without a value in `.env.example` (the env-docs test requires every active line to be a server variable). Not in
`ENV_KEYS`, so the deploy check does not allow it.
