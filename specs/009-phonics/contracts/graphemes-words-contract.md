# Graphemes & Words — cross-project contract (v1)

Shared by cl-cms-express-api (feature 009) and cl-cms-app (feature 007). Change only via the orchestrator.

## Domain model
Per language (languages are the EXISTING `languages` feature, keyed by `code`):

- **Grapheme**: a written unit ("c", "sh", "ane"). Has optional image.
- **Phoneme**: a sound in the language. `label` required (e.g. "c", "/k/"), `ipa` optional. FTM has no IPA, so seeded phonemes have `ipa: null` and `label` = the tile text.
- **Sound** (grapheme–phoneme correspondence, GPC): links one grapheme to one phoneme. Holds the audio. A grapheme can have many sounds ("c"→/k/, "c"→/s/).
- **Word**: text + optional audio + ordered **segments**; each segment references one Sound (not just a grapheme), so the word knows which sound each part makes.

## Tables (Postgres, Drizzle; ids are app-generated UUID text, timestamps timestamptz(3))
- `graphemes(id pk, language_code, text, notes default '', image_key null, image_type null, created_at, updated_at)` unique(language_code, text)
- `phonemes(id pk, language_code, label, ipa null, created_at, updated_at)` unique(language_code, label)
- `grapheme_sounds(id pk, grapheme_id, phoneme_id, audio_key null, audio_type null, sort_order int, created_at, updated_at)` unique(grapheme_id, phoneme_id)
- `words(id pk, language_code, text, audio_key null, audio_type null, created_at, updated_at)` unique(language_code, text)
- `word_segments(word_id, position int, sound_id)` pk(word_id, position)

Per 008's design: **no DB foreign keys**. Services enforce every reference rule (existence checks, 409s, cascading deletes including object cleanup) identically in mock and Postgres modes. Uniqueness is case-sensitive ("A" and "a" are distinct). Sorting uses shared JS `localeCompare` comparators, not `ORDER BY`.

One API feature folder (`phonics`) owns graphemes, phonemes, sounds and words. Cross-feature needs go through ports wired in `app.ts`:
- languages → phonics: "count phonics items for language" so deleting a language that has graphemes/phonemes/words → 409.
- phonics → languages: "language exists" check (unknown language on create → 400 VALIDATION_ERROR).

Mock mode is required: mock repositories, fixtures (including the base seed) and shared repository contract scenarios. Fixture and seed ids are fixed UUIDs so seeding is idempotent.

## Object storage
Use the existing `ObjectStore`. Keys:
- `graphemes/{graphemeId}/image.{ext}`
- `graphemes/{graphemeId}/sounds/{soundId}/audio.{ext}`
- `words/{wordId}/audio.{ext}`

Drivers, selected by `OBJECT_STORE_DRIVER=local|gcs` (default `local`):
- `local`: existing, `OBJECT_STORE_DIR`, default `data/objects`, git-ignored.
- `gcs`: new, bucket `GCS_CMS_BUCKET`, Application Default Credentials, no key files. Adds `@google-cloud/storage` (justify per constitution; must pass the no-native-build install guard). Update env docs, `.env.example`, the env-docs test and `scripts/ci/check-deploy-env.sh`.

Extensions in keys are lower-case (key regex `^[a-z0-9][a-z0-9/_.-]*$`). Replacing a file explicitly deletes the old key (e.g. png→jpg). Deleting an entity deletes its objects.

Uploads: multipart field `file`, via existing `parseMultipart`.
- Audio: audio/mpeg, audio/wav, audio/ogg, audio/webm; max 5 MB.
- Image: image/png, image/jpeg, image/webp; max 5 MB.
- Wrong type → 415, too large → 413.
Files are served through authenticated GET routes that stream bytes with their content type and `Cache-Control: private, no-cache` (no static serving). The client appends `?v=<updatedAt>` to file URLs; the server ignores unknown query params.
WAV aliases `audio/x-wav`, `audio/wave` and `audio/vnd.wave` are accepted and stored as `audio/wav`. `audio/mp3` is accepted and stored as `audio/mpeg`. For audio uploads, `video/webm` (how browsers label `.webm` files) is accepted and stored as `audio/webm`.

Upload responses: `PUT .../image` → `Grapheme`; `PUT .../sounds/:soundId/audio` → `Sound`; `PUT /api/words/:id/audio` → `Word`. `PATCH /api/phonemes/:id` → `Phoneme`.

## Auth
Reads: signed-in. Writes: `EDITOR_ROLES`. Errors use the existing `{ error: { code, message, details? } }` envelope.

## DTOs
```ts
Grapheme = {
  id: string; languageCode: string; text: string; notes: string;
  hasImage: boolean;
  sounds: Sound[];            // ordered by sortOrder
  createdAt: string; updatedAt: string;
}
Sound = {
  id: string; graphemeId: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean; sortOrder: number;
}
Phoneme = { id: string; languageCode: string; label: string; ipa: string | null }
Word = {
  id: string; languageCode: string; text: string; hasAudio: boolean;
  segments: { position: number; sound: Sound & { graphemeText: string } }[];
  createdAt: string; updatedAt: string;
}
```

## Endpoints
Graphemes
- `GET    /api/graphemes?language={code}` → `Grapheme[]` sorted by text. `language` required (400 if missing).
- `POST   /api/graphemes` `{languageCode, text, notes?}` → 201 `Grapheme` + Location. Duplicate text in language → 409. Unknown language → 400.
- `GET    /api/graphemes/:id` → `Grapheme` (404).
- `PATCH  /api/graphemes/:id` `{text?, notes?}` → `Grapheme`.
- `DELETE /api/graphemes/:id` → 204. 409 if any of its sounds is used in a word segment.
- `PUT    /api/graphemes/:id/image` multipart → `Grapheme`. `GET` → bytes (404 if none). `DELETE` → 204.

Sounds (nested under grapheme)
- `POST   /api/graphemes/:id/sounds` `{phonemeId}` → 201 `Sound`. Phoneme must be same language (400). Duplicate → 409.
- `PATCH  /api/graphemes/:id/sounds/:soundId` `{phonemeId?, sortOrder?}` → `Sound`.
- `DELETE /api/graphemes/:id/sounds/:soundId` → 204. 409 if used in a word segment.
- `PUT|GET|DELETE /api/graphemes/:id/sounds/:soundId/audio` (same semantics as image).

Phonemes
- `GET    /api/phonemes?language={code}` → `Phoneme[]` sorted by label.
- `POST   /api/phonemes` `{languageCode, label, ipa?}` → 201. Duplicate label → 409.
- `PATCH  /api/phonemes/:id` `{label?, ipa?}`; `DELETE` → 204, 409 if used by a sound.

Words
- `GET    /api/words?language={code}` → `Word[]` sorted by text.
- `POST   /api/words` `{languageCode, text, segments: string[] /* soundIds, in order */}` → 201 `Word`. Every sound must belong to a grapheme of the same language (400). Duplicate text → 409. Segments may be empty.
- `GET    /api/words/:id`; `PATCH /api/words/:id` `{text?, segments?}` (segments replaces the whole list); `DELETE` → 204 (deletes audio).
- `PUT|GET|DELETE /api/words/:id/audio`.

## Seeding
1. **Base seed** (part of normal `db:seed`): English language present; the 26 letters a–z as English graphemes, each with one phoneme (label = the letter, ipa null) and one sound, no files. Idempotent.
2. **FTM seeder** — manually run, local DB only (`assertLocalDatabaseUrl`), `npm run db:seed:ftm`, registered as a named seeder in the `scripts/db.ts` command map with a `{ db, objects, env }` context. Postgres only. Idempotent for rows and objects (re-running changes nothing).
   - Source dir from env `FTM_SOURCE_DIR`, default `../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english` (contains `ftm_english.json` and `audios/*.mp3`). Fail clearly if absent.
   - Graphemes: every distinct `StoneText` across all levels (targets + foils, about 88: a–z plus sh, cr, ane, eep…), each with one phoneme (label = tile text) and one sound. Attach `audios/<tile>.mp3` to the sound when it exists (`q` has none, only `qu`).
   - Words: the prompts of `LevelType: "Word"` (spell) levels, deduplicated (80 in the English JSON). Segments = that puzzle's `targetstones` in order, each mapped to the tile's sound. Word audio = `audios/<word>.mp3`.
   - Files go through the ObjectStore under the keys above. Trim whitespace in any audio path.
