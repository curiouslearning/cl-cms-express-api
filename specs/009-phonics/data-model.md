# Data model: Phonics (009)

All ids are application-generated UUID text; dates are `instant()` (`timestamptz(3)`); no foreign keys (008).
Uniqueness is case-sensitive (plain `text` unique indexes). Record types are `$inferSelect` of each table.

## graphemes

| column | type | notes |
|---|---|---|
| id | text pk | |
| language_code | text not null | languages.code (checked by the service) |
| text | text not null | trimmed, 1–100 chars |
| notes | text not null default '' | trimmed, ≤ 1000 |
| image_key | text null | `graphemes/{id}/image.{ext}` |
| image_type | text null | stored content type |
| created_at, updated_at | timestamptz(3) not null | updated on text, notes, image |

Unique `(language_code, text)` → `graphemes_language_text_unique`.

## phonemes

| column | type | notes |
|---|---|---|
| id | text pk | |
| language_code | text not null | |
| label | text not null | trimmed, 1–100 |
| ipa | text null | trimmed, ≤ 100, empty → null |
| created_at, updated_at | timestamptz(3) not null | |

Unique `(language_code, label)`.

## grapheme_sounds

| column | type | notes |
|---|---|---|
| id | text pk | |
| grapheme_id | text not null | |
| phoneme_id | text not null | same language as the grapheme |
| audio_key | text null | `graphemes/{graphemeId}/sounds/{id}/audio.{ext}` |
| audio_type | text null | |
| sort_order | integer not null | new sound: max + 1 (0 first) |
| created_at, updated_at | timestamptz(3) not null | |

Unique `(grapheme_id, phoneme_id)`; index `phoneme_id` (phoneme in-use check).

## words

| column | type | notes |
|---|---|---|
| id | text pk | |
| language_code | text not null | |
| text | text not null | trimmed, 1–100 |
| audio_key | text null | `words/{id}/audio.{ext}` |
| audio_type | text null | |
| created_at, updated_at | timestamptz(3) not null | updated on text, segments, audio |

Unique `(language_code, text)`.

## word_segments

| column | type | notes |
|---|---|---|
| word_id | text not null | |
| position | integer not null | 0-based, contiguous |
| sound_id | text not null | sound of a grapheme in the word's language |

Primary key `(word_id, position)`; index `sound_id` (sound in-use check).

## Ordering (shared comparators in `phonics.repository.ts`)

- graphemes: `text.localeCompare`, then id; phonemes: `label`, then id; words: `text`, then id.
- sounds: `sortOrder`, then `createdAt`, then id. Segments: `position`.

## Repository outcomes

`'taken'` (unique key in use), `'missing'` (a referenced row is gone), `'in-use'` (a delete is referenced),
`'not-found'` (the row itself is gone). The service maps them to 409, 400, 409 and 404.

## Base seed (fixtures; mock and `db:seed`)

English (`en`, from the languages fixtures) with 26 graphemes a–z (notes '', no image), 26 phonemes (label = letter,
ipa null) and 26 sounds (sortOrder 0, no audio), created/updated `2026-10-13T00:00:00.000Z`, ids per research R2.
No words.

## Object keys

`graphemes/{graphemeId}/image.{png|jpg|webp}`, `graphemes/{graphemeId}/sounds/{soundId}/audio.{mp3|wav|ogg|webm}`,
`words/{wordId}/audio.{mp3|wav|ogg|webm}`.
