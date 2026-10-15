# Public phonics audio as implemented (for cl-cms-app and ftm-cms)

Base: the API origin. Errors use `{ "error": { "code", "message", "details"? } }`.

| Method | Path | Auth | Success | Errors |
|---|---|---|---|---|
| GET (and HEAD) | `/api/public/graphemes/{graphemeId}/sounds/{soundId}/audio` | none | 200 audio bytes, or 304 | 400 malformed id, 404, 429 |
| GET (and HEAD) | `/api/public/words/{wordId}/audio` | none | 200 audio bytes, or 304 | 400 malformed id, 404, 429 |

Headers on every response of these paths (success, 304, errors, preflight):

- `Access-Control-Allow-Origin: *`; never `Access-Control-Allow-Credentials`. A preflight (`OPTIONS` with
  `Access-Control-Request-Method`) answers 204 with `Access-Control-Allow-Methods: GET, OPTIONS`.
- `Cache-Control: no-cache`.
- Never `Vary: *` (the game's service worker `cache.add` rejects it); no `Vary` is sent on these paths.

On 200: `Content-Type` = the stored type (`audio/mpeg`, `audio/wav`, `audio/ogg` or `audio/webm`), the whole file,
and `ETag: "<base64url SHA-256 of the bytes>"` (strong). The same `ETag` with `If-None-Match` → 304, no body. A
replaced file gets a new `ETag`.

404 (`NOT_FOUND`): unknown grapheme, sound or word; a sound of another grapheme; no audio; the stored file is gone.

Response fields added (every other field unchanged):

- `Sound.publicAudioUrl: string | null` — in `Grapheme.sounds[]`, every sound write answer (`POST …/sounds`,
  `PATCH …/sounds/{id}`, `PUT …/sounds/{id}/audio`) and `Word.segments[].sound`.
  `<base>/api/public/graphemes/{graphemeId}/sounds/{soundId}/audio`, or `null` when `hasAudio` is false.
- `Word.publicAudioUrl: string | null` — `<base>/api/public/words/{wordId}/audio`, or `null` when `hasAudio` is false.

`<base>` = `PUBLIC_API_BASE` when set, else the request's `protocol://host` (honours `TRUST_PROXY`) — the same rule as
a content's `publicUrl`.

App schemas: the `x-cms-source` annotation keyword is accepted (any value) and never affects validation.

Known MVP risk: anyone with a public audio link can fetch that audio (ids are random UUIDs). Accepted for now.
