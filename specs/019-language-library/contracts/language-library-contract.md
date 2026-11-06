# Contract: Language library API (v1)

Base path `/api`. All routes are `signed-in` (session cookie or bearer token). JSON bodies; errors use the envelope
`{ "error": { "code", "message", "details?" } }`. Ids are UUIDs (a malformed one is `400 VALIDATION_ERROR`).
"Editor" = `requireRole(EDITOR_ROLES)` (admin, user); contributors read only (`403 FORBIDDEN` on writes).
Dates are ISO 8601 UTC. This is the contract the frontend language-library spec codes against.

## 1. Shared types

```ts
type AssetType = 'grapheme' | 'phoneme' | 'syllable' | 'word' | 'sentence';

interface LibraryAssetSummary {
  id: string;               // registry id = the asset's own id (use it with /api/words/{id}, /api/syllables/{id}, ...)
  key: string;              // stable, e.g. "sw.word.kitabu"; never changes when text is edited
  type: AssetType;
  languageCode: string;
  text: string;             // grapheme text, phoneme label, syllable/word/sentence text
  gloss: string | null;     // words and sentences; null otherwise
  pronunciation: string | null; // word: its segments' phoneme IPA (label if no IPA) joined by single spaces, e.g.
                            // "k i t a b u", null with no segments; phoneme: its IPA or null; others: null
  tags: string[];           // words; [] otherwise
  audioState: 'linked' | 'missing';
  audioUrl: string | null;  // stable relative GET path of the audio ("/api/words/{id}/audio"), authenticated by the
                            // cookie session (section 8); null when missing, and for grapheme and phoneme (audio
                            // lives on their sounds, see detail)
  soundsWithAudio: number | null; // graphemes only
  soundsTotal: number | null;     // graphemes only
  usedByApps: { appId: string; appName: string }[]; // by app name
  createdAt: string;
  updatedAt: string;        // changes with text, gloss, tags, segments or audio
}
```

Audio state: word, syllable, sentence `linked` iff audio stored; grapheme `linked` iff it has >= 1 sound and every sound
has audio; phoneme `linked` iff >= 1 sound using it has audio.

## 2. Library read

### GET /api/library/summary?language={code}

`language` required (400 if missing/blank). Unknown language: all zeros (as phonics lists do). Read-only.

200:
```json
{
  "languageCode": "sw",
  "counts": {
    "grapheme":  { "total": 30,  "missingAudio": 4 },
    "phoneme":   { "total": 28,  "missingAudio": 2 },
    "syllable":  { "total": 0,   "missingAudio": 0 },
    "word":      { "total": 512, "missingAudio": 37 },
    "sentence":  { "total": 12,  "missingAudio": 12 }
  },
  "latestSnapshotId": "sw-2026-11-06.2"
}
```
`latestSnapshotId` is `null` before the first snapshot. Use `counts[type].total` for tab badges.

### GET /api/library/assets

Query: `language` (required), `type` (required, an `AssetType`), `q` (optional, case-insensitive "text contains",
max 100), `tag` (optional, words only, exact tag; ignored for other types), `audio` (`missing` | `linked`),
`usedBy` (`any` | `none` | an app id; an id that is not an existing app is `400 VALIDATION_ERROR` on `usedBy`), `sort` (`text` default, locale-aware then id | `updatedAt` newest first),
`limit` (1-200, default 50), `offset` (>= 0, default 0). Unknown parameters are ignored; invalid values 400.

200: `{ "items": LibraryAssetSummary[], "total": number, "limit": number, "offset": number }` where `total` counts
all matches ignoring paging.

### GET /api/library/assets/{id}

200: `LibraryAssetDetail` = `LibraryAssetSummary` plus:
```ts
interface SoundView { id: string; graphemeId: string; graphemeText: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean; audioUrl: string | null;   // "/api/graphemes/{g}/sounds/{s}/audio" when hasAudio
  sortOrder: number }
interface SegmentView { position: number; sound: SoundView }
interface LibraryAssetDetail extends LibraryAssetSummary {
  detail:
    | { type: 'grapheme'; notes: string; hasImage: boolean; sounds: SoundView[] }   // sounds by sortOrder
    | { type: 'phoneme';  ipa: string | null; sounds: SoundView[] }                // sounds that use this phoneme
    | { type: 'syllable' }
    | { type: 'word';     segments: SegmentView[] }
    | { type: 'sentence' };
  usedBy: {
    appId: string; appName: string;
    contents: { contentId: string; contentName: string; langCode: string;
                active: boolean;                       // some live version is on the app's active schema version
                references: { path: string; type: string; id: string }[] }[];  // JSON Pointer paths, e.g. /Levels/3/Puzzles/0/...
  }[];                                                  // by app name, then content name; [] when unused
}
```
404 `NOT_FOUND` for an id that is not a live asset (retired ids too).

### GET /api/library/assets/{id}/usages

200: `Usage[]` exactly as `GET /api/words/{id}/usages` (spec 017 contract §8.5), for any asset type. 404 as above.

## 3. Snapshots

```ts
interface LibrarySnapshot {
  id: string;            // "<languageCode>-<YYYY-MM-DD>.<n>", UTC day, n from 1
  languageCode: string; day: string; n: number;
  digest: string;        // SHA-256 hex of the items' fingerprints; equal digest = identical library
  assetCount: number;
  counts: Record<AssetType, number>;
  createdAt: string;
  createdBy: string | null;   // the creator's email for editors; null for contributors (T022)
}
interface SnapshotItem { assetId: string; type: AssetType; key: string; text: string;
  contentFingerprint: string; audioFingerprint: string | null }   // SHA-256 hex
// audioFingerprint is null without audio, and always null for a phoneme: a phoneme's registry row carries no audio
// fingerprint, because sound audio is captured on the grapheme's row (its audio fingerprint covers all its sounds).
interface LibrarySnapshotDetail extends LibrarySnapshot { items: SnapshotItem[] }   // by type, then key
```

| Operation | Roles | Success | Errors |
|---|---|---|---|
| `POST /api/library/snapshots` body `{ "languageCode": string }` | editor | `201` + `Location: /api/library/snapshots/{id}` + `LibrarySnapshotDetail & { unchanged: false }` (new); `200` + the latest snapshot `& { unchanged: true }` when the library is identical to it (nothing is created) | 400 `VALIDATION_ERROR` (blank or unknown `languageCode`), 403 |
| `GET /api/library/snapshots/{id}` | signed-in | 200 `LibrarySnapshotDetail` | 404 (also a malformed id: 404, since ids are not UUIDs; the only 400 is the generic one for a malformed percent-escape in the path) |
| `GET /api/library/snapshots/latest?language={code}` | signed-in | 200 `LibrarySnapshotDetail` | 400 missing `language`, 404 none yet |
| `GET /api/library/snapshots?language={code}&limit&offset` | signed-in | 200 `{ items: LibrarySnapshot[], total, limit, offset }`, newest first | 400 |

Snapshots are immutable: there is no update or delete, and the database refuses an UPDATE or DELETE of a snapshot row.
`createdBy` is the creator's email for editors (admin, user) and `null` for contributors. Creating is one database transaction over stored fingerprints
(no audio is read), so it is fast regardless of the audio size. `unchanged` is only on the POST answer; a CLT-138 build
can call POST every time and store the returned `id` either way.

## 4. Syllables: `/api/syllables`

```ts
interface Syllable { id: string; key: string; languageCode: string; text: string;
  hasAudio: boolean;
  createdAt: string; updatedAt: string }
```

| Operation | Roles | Request | Success | Errors |
|---|---|---|---|---|
| `GET /api/syllables?language=` | signed-in | | 200 `Syllable[]` by text | 400 missing language |
| `POST /api/syllables` | editor | `{ languageCode, text (1-100, trimmed) }` | 201 + `Location` + `Syllable` | 400 (unknown language, blank text), 409 text taken in this language |
| `GET /api/syllables/{id}` | signed-in | | 200 | 404 |
| `PATCH /api/syllables/{id}` | editor | `{ text? }` (language immutable) | 200 | 400, 404, 409 |
| `DELETE /api/syllables/{id}` | editor | | 204 (also removes the audio file) | 404, 409 `REFERENCED` (a live content references it) |
| `GET /api/syllables/{id}/usages` | signed-in | | 200 `Usage[]` | 404 |
| `PUT /api/syllables/{id}/audio` | editor | multipart, field `file`; `audio/mpeg`, `audio/wav`, `audio/ogg`, `audio/webm` (aliases as for words); <= 5 MB | 200 `Syllable` | 400 empty/missing file, 404, 413, 415 |
| `GET /api/syllables/{id}/audio` | signed-in | | 200 bytes, stored `Content-Type`, `Cache-Control: private, no-cache` | 404 no audio |
| `DELETE /api/syllables/{id}/audio` | editor | | 204 (also when none) | 404 |

A syllable is text plus optional audio; it has no composition (not built until asked).

## 5. Sentences: `/api/sentences`

```ts
interface Sentence { id: string; key: string; languageCode: string; text: string;
  gloss: string | null; hasAudio: boolean; createdAt: string; updatedAt: string }
```

Same operations, roles and errors as syllables, with `POST` body `{ languageCode, text (1-500), gloss?: string | null
(<= 500) }`, `PATCH` body `{ text?, gloss? }` (`gloss: null` or `""` clears).

## 6. Changed existing routes (additive)

`Word` gains `gloss: string | null` and `tags: string[]` in every response that returns a word (`GET /api/words`,
`GET /api/words/{id}`, `POST`, `PATCH`, `PUT .../audio`).
`POST /api/words` accepts optional `gloss` (<= 500, trimmed, `""` stores null) and `tags` (<= 20 strings, each 1-40
trimmed, no duplicates, default `[]`); `PATCH /api/words/{id}` accepts them (`tags` replaces the list). Everything
else about the phonics routes, the public audio routes (`/api/public/graphemes`, `/api/public/words`) and the
resolved-content projections is unchanged: `gloss` and `tags` are **not** in the public projection.
Existing phonics 409 and 400 behaviour is unchanged.

## 7. Errors

**Language delete** (`DELETE /api/languages/{code}`, existing route): the `409` also covers the library: a language that
still has syllables, sentences or **snapshots** is refused. Snapshots are immutable and cannot be removed, so a language
with any snapshot cannot be deleted until language retirement (CLT-122) exists.

**Audio uploads** (`PUT .../audio` of words, syllables, sentences and grapheme sounds): besides the declared type, the
file's first bytes must match it (mp3: `ID3` or an MPEG frame sync; wav: `RIFF....WAVE`; ogg: `OggS`; webm: EBML
`1A 45 DF A3`); a mismatch is `415 UNSUPPORTED_MEDIA_TYPE` with a message naming the declared type.

`400 VALIDATION_ERROR` (params, query incl. an unknown `usedBy` app, body; `details[].path` names the field), `401`, `403 FORBIDDEN`,
`404 NOT_FOUND`, `409 CONFLICT` (text taken), `409 REFERENCED` (delete of a referenced asset), `413 PAYLOAD_TOO_LARGE`,
`415 UNSUPPORTED_MEDIA_TYPE`. Rate limits as everywhere (429).

## 8. For the frontend: notes

- Tabs: `GET /api/library/summary` once per language, then `GET /api/library/assets` per tab with the filters.
- Open an asset: `GET /api/library/assets/{id}` (detail and "used by").
- Play audio: `audioUrl` and `SoundView.audioUrl` are authenticated paths: fetch with the session, or use the
  `publicAudioUrl` of words and grapheme sounds from the phonics routes for an `<audio>` element.
- Upload/record: `PUT /api/words|syllables|sentences/{id}/audio` or `PUT /api/graphemes/{g}/sounds/{s}/audio`
  (multipart `file`); the library lists reflect the change on the next read.
- A key is for display and references; use `id` for every API call.
- **Freshness (G4)**: every write (asset create/edit/delete, audio put/delete, sound changes) and its library bookkeeping
  commit in one transaction, so the next `summary`, `assets` or `assets/{id}` read reflects it immediately; no refresh
  delay, no eventual consistency. Counts and lists never lag the phonics/syllable/sentence routes.
- **Audio auth (G2)**: `audioUrl` is a stable path (not signed, not expiring). The session cookie (`HttpOnly;
  SameSite=Lax`) authenticates it. With the app and API on the same site, `<audio src={audioUrl}>` works. If the test
  environment serves them on different sites (separate `*.run.app` hosts), a Lax cookie is not sent on `<audio src>`:
  use `fetch(audioUrl, { credentials: 'include' })` (the app origin must be in the API's CORS allow-list) and play a
  blob URL. Words and grapheme sounds additionally have credential-free `publicAudioUrl`s from the phonics routes.
- **Phoneme delete (G8)**: `DELETE /api/phonemes/{id}` is 409 while any sound uses the phoneme, and a sound that a
  content references cannot be deleted (409 `REFERENCED`), so a phoneme whose sound is referenced cannot be deleted.
  The library `usedBy` of a phoneme lists exactly those references.
