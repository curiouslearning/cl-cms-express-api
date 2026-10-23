# App management — cross-project contract

> **Superseded in part by v5**: `specs/017-schema-builder/contracts/schema-builder-contract.md` (schema versions,
> activation, content versions, resolved references; the CMS no longer fetches `content-schema.json` by itself).
> Where they differ, v5 wins. The text below is kept as written for spec 011.

Status: draft v3 (2026-10-14; v2 added schema discovery, schema reload and the schema-driven content form — §4; v3 adds CMS grapheme/word pickers and public phonics audio — §5). Owner: orchestrator. Projects: `ftm-cms/` (FTM fork), `cl-cms-express-api/`, `cl-cms-app/`.

## Goal
The CMS manages *apps* (games such as Feed The Monster). Each app has a saved copy of its **content schema**
(JSON Schema). The CMS stores **contents** for an app: JSON documents validated against that schema, one language
each. The CMS can **launch** the app in a new browser tab with a selected content. The app fetches the content
from the URL passed in the `content` query parameter.

## 1. App side (ftm-cms)
- The app ships no level content. `ftm-cms/content-schema.json` (JSON Schema draft 2020-12) describes the content
  document the app expects. That is the existing `ftm_<lang>.json` shape: `title`, `RightToLeft`, `FeedbackTexts`,
  `majversion`, `minversion`, `langname`, `FeedbackAudios`, `OtherAudios`, `Levels[]`.
- The schema's top-level `"x-schema-version"` is a semver string (start at `"1.0.0"`). Change it whenever the
  schema changes.
- Launch: `<appUrl>?content=<url-encoded absolute URL>`. The app does `GET <content>` and treats the JSON response
  body as the content document. If `content` is missing, or the fetch or shape check fails, the app shows a clear
  error screen instead of the game. Other existing query params (`cr_user_id`, `cr_lang`, …) keep working.
- **Schema discovery (v2):** the deployed app serves its schema at `<appUrl>/content-schema.json` (copied into the
  build output and served by the dev server, `Content-Type: application/json`). See §4 for how the URL is derived.
- Audio and image URLs inside the content are absolute (the existing data already uses
  `https://feedthemonster.curiouscontent.org/lang/<lang>/audios/...`).

## 2. API (cl-cms-express-api) — follow the existing route prefix, error format and auth conventions
### Data
- `apps`: `id` (uuid), `name` (unique, trimmed, 1–100), `url` (absolute http/https), `schema` (JSONB; must
  compile with Ajv draft 2020-12 and have a string `x-schema-version`), `schemaVersion` (copied from
  `schema["x-schema-version"]`), `createdAt`, `updatedAt`, `createdBy`.
- `app_contents`: `id` (uuid), `appId` (FK), `name` (1–100, unique per app+language), `langCode` (FK to languages.code),
  `schemaVersion` (the app's schemaVersion when the content was last validated), `data` (JSONB), `createdAt`,
  `updatedAt`, `createdBy`, `updatedBy`.

Validation: Ajv 8 `Ajv2020` (draft 2020-12) in strict mode, with `ajv.addKeyword({ keyword: 'x-schema-version', schemaType: 'string' })`
registered, or the FTM schema won't compile. Compile and cache per (appId, schemaVersion).
Reference schema: `ftm-cms/content-schema.json` (commit 702627c9, x-schema-version 2.1.0, no `$id`, carries `x-cms-source` — §5; sha256 of the LF bytes f149c308…9946ce). Copy it with `git -C ftm-cms show 702627c9:content-schema.json` (the working copy may have CRLF). (2.0.0 was 6e50ea5d.)

### Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/apps` | any signed-in | `[{id,name,url,schemaVersion,contentCount,createdAt,updatedAt}]` by name |
| POST | `/apps` | admin | `{name,url,schema?}` → 201 full app. Without `schema` the API fetches it from the app (§4). 400 invalid, 409 duplicate name, 422 `SCHEMA_FETCH_FAILED` |
| POST | `/apps/:id/schema/reload` | admin | v2. Fetches the schema from the app (§4), validates and stores it like a PATCH of `schema`. 200 full app. 422 `SCHEMA_FETCH_FAILED`, 400 if it doesn't compile |
| GET | `/apps/:id` | any signed-in | full app incl. `schema`. 404 |
| PATCH | `/apps/:id` | admin | any of `{name,url,schema}`. Existing contents are NOT re-validated; they keep their own `schemaVersion` |
| DELETE | `/apps/:id` | admin | 409 if it still has contents, 204 otherwise |
| GET | `/apps/:id/contents?lang=<code>` | any signed-in | list without `data`: `{id,appId,name,langCode,schemaVersion,publicUrl,createdAt,updatedAt}` (full content adds `data`). `lang` optional filter |
| POST | `/apps/:id/contents` | editor roles | `{name,langCode,data}`. `data` validated against the app schema → 422 with `errors:[{path,message}]` inside the project's error envelope. 201 full content |
| GET | `/apps/:id/contents/:contentId` | any signed-in | full content incl. `data` |
| PATCH | `/apps/:id/contents/:contentId` | editor roles | any of `{name,langCode,data}`; revalidates `data` and stamps the current app schemaVersion |
| DELETE | `/apps/:id/contents/:contentId` | editor roles | 204 |
| GET | `/public/contents/:contentId` | **none** | returns the raw `data` document only. CORS `Access-Control-Allow-Origin: *`, `Cache-Control: no-store`. 404 JSON when unknown |

Launch URL (built by the frontend from the content's `publicUrl`): parse `app.url` with `URL`, set the search param
`content` to `publicUrl` (`url.searchParams.set('content', publicUrl)`), keep any existing params and the hash. The
frontend never builds the public content URL itself.
The API exposes the public base URL the frontend should use (an existing config or env pattern, e.g. `PUBLIC_BASE_URL`, falling
back to the request origin).

Known MVP risk: anyone with a content id can read it through the public endpoint. Ids are random UUIDs. Accepted for now.

### Seed (mock fixtures AND Postgres seed)
- App: name `Feed The Monster`, url `http://localhost:8080/`, schema = exact copy of `ftm-cms/content-schema.json`.
- Content: name `English – starter levels`, langCode = the English code used by the languages fixtures, data =
  `FeedTheMonsterJS/lang/english/ftm_english.json` with all top-level fields and only `Levels[0..2]` (3 levels). It must validate
  against the schema.

## 3. Frontend (cl-cms-app)
- Nav entry **Apps**.
- `/apps`: table (name, url, schema version, content count, updated). Admins see Create.
- Create/edit app (admin): name, url. By default the schema is loaded from the app on save (v2, §4); a schema JSON
  file upload stays as a fallback (shows the parsed `x-schema-version` before saving). The app page has
  **Reload schema** (admin) and shows `schemaUrl` and `schemaFetchedAt`.
- `/apps/:id`: app details, read-only schema viewer with download, and a contents table with a **language filter**
  (`?lang=`). Each row has an "outdated" badge when `content.schemaVersion !== app.schemaVersion`, plus Edit, Delete and **Launch**.
- Content create/edit (editor roles): name, language select, and the document editor of §4 (Form tab + JSON tab).
  Show 422 `errors[]` on the matching form fields where the path resolves, and as a list of `path: message`.
- Launch: `window.open(launchUrl, '_blank', 'noopener,noreferrer')`.

## 4. v2 additions (2026-10-13)
### Schema discovery
- `schemaUrl` = `new URL('content-schema.json', base)` where `base` is `app.url` without query, hash and userinfo.
  If the path's last segment contains a `.` (a file such as `index.html`) it is dropped; otherwise a `/` is appended to
  the path if it doesn't already end with one. `http://localhost:8080/` → `http://localhost:8080/content-schema.json`;
  `https://x.org/ftm?x=1` → `https://x.org/ftm/content-schema.json`; `http://localhost:8080/index.html?x=1#y` →
  `http://localhost:8080/content-schema.json`; `https://x.org/a/b.html` → `https://x.org/a/content-schema.json`.
- An app `url` with a username or password is refused (400 `VALIDATION_ERROR` on `url`).
- The **API** fetches it server-side (no CORS needed on the app host): GET, no credentials or cookies, 10 s timeout,
  5 MB cap, at most 3 redirects and only to http(s), 2xx required, body must parse as a JSON object. The result then
  goes through the same checks as an uploaded schema (Ajv2020 strict compile + string `x-schema-version`).
- Any fetch problem (network, timeout, non-2xx, too large, not JSON, not an object) → 422
  `{ error: { code: "SCHEMA_FETCH_FAILED", message: "<names schemaUrl and the reason>" } }`. Compile problems stay 400
  `VALIDATION_ERROR`.
- The fetcher is an injectable dependency so tests and mock mode can stub it; the mock seed's FTM app is unaffected.
- Full app responses add `schemaUrl` (derived, always present) and `schemaFetchedAt` (ISO time of the last
  successful fetch; `null` when the schema was uploaded). The app list is unchanged.
- Known MVP risks: an admin can make the API fetch any http(s) URL (SSRF), and an admin-supplied schema can contain a
  catastrophic `pattern` regex that stalls content validation (ReDoS). Both admin-only. Accepted for now; record them.

### Content document editor (frontend)
- **Form tab:** a nested form generated from `app.schema` with react-jsonschema-form (`@rjsf/mui` +
  `@rjsf/validator-ajv8`, validator built with `Ajv2020` and the `x-schema-version` keyword registered). Field labels
  and help text come from the schema's `title`/`description`. Arrays (`Levels` → `Puzzles` → …) can be added,
  removed, reordered and collapsed.
- **JSON tab:** the existing textarea + "Load from file", editing the **same** document. Switching tabs carries the
  document over; invalid JSON blocks switching to the Form tab with the parser's message.
- New content starts from the schema's defaults. Saving validates client-side first (nothing is sent while invalid),
  then the server's 422 is shown as above.
- The selected language is the content's `langCode` (from the CMS languages list).
- Must stay usable with a full FTM language document (~1–2 MB, dozens of levels): nested arrays render collapsed /
  lazily so opening and typing do not freeze the page.

## 5. v3 additions (2026-10-14): pick letters, words and audio from the CMS
User decisions: pickers that list the CMS graphemes/words of the content's language, **free text still allowed**
(flagged "not in CMS", never blocked); **no auto-fill** between fields; CMS audio reaches the game through **public
audio links**.

### Schema annotation `x-cms-source` (ftm-cms, schema 2.1.0, additive)
- A string or array of strings on a string property, telling the CMS where the value can be picked from. Values:
  - `"grapheme"` — a grapheme's `text` in the content's language.
  - `"word"` — a word's `text` in the content's language.
  - `"audio"` — the `publicAudioUrl` of a grapheme sound or a word in the content's language.
- FTM 2.1.0 annotates exactly: `stone.StoneText` → `"grapheme"`; `prompt.PromptText` → `["grapheme","word"]`
  (letter for LetterOnly, word for LetterInWord/Word); `prompt.PromptAudio` → `"audio"` (put the keyword next to the
  `$ref`). Nothing else.
- It is an annotation only: it never affects validation. Every validator (ftm-cms tests, API Ajv, frontend Ajv)
  registers it like `x-schema-version`: `ajv.addKeyword({ keyword: 'x-cms-source' })` (annotation, no validate
  function). Without that, strict Ajv refuses the schema.
- Unknown `x-cms-source` values are ignored by the CMS (field renders as plain text).

### Public phonics audio (cl-cms-express-api)
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/public/graphemes/:graphemeId/sounds/:soundId/audio` | **none** | the sound's audio bytes |
| GET | `/api/public/words/:wordId/audio` | **none** | the word's audio bytes |
- Same CORS treatment as `/api/public/contents/:id`: `Access-Control-Allow-Origin: *`, never credentials, preflight
  OK, also on errors. Never send `Vary: *` (the game's service worker `cache.add` rejects it); `Vary: Origin` is fine. `Content-Type` = the stored type. `Cache-Control: no-cache` with an `ETag` (files are replaced
  in place). 404 JSON when the grapheme/sound/word is unknown or has no audio; 400 for malformed ids.
- `Sound` gains `publicAudioUrl` (absolute, built from `PUBLIC_API_BASE` like `publicUrl`; `null` when
  `hasAudio` is false). `Word` gains `publicAudioUrl` the same way. Everything else unchanged.
- Known MVP risk (same as contents): anyone with a link can fetch that audio. Ids are random UUIDs.

### Content form (cl-cms-app)
- A field with `x-cms-source` renders as an autocomplete/combobox (free text allowed) whose options come from
  `GET /api/graphemes?language=<langCode>` and/or `GET /api/words?language=<langCode>` for the content's selected
  language (load once per language and cache; ~100 items per language).
  - `"grapheme"`: grapheme texts. `"word"`: word texts. Both: two labelled groups.
  - `"audio"`: one option per grapheme sound with audio (label e.g. `a — /a/`) and per word with audio; the value
    written is its `publicAudioUrl`; each option can be previewed (play) in the CMS.
- A value not found in the current language's options shows a non-blocking "not in CMS" hint. Saving is never
  blocked by it.
- Changing the content's language reloads the options (values are kept; hints update).
- No auto-fill: picking one field never changes another.
- Contributors (read-only) see values, not editable pickers.

### Game (ftm-cms)
- CMS audio URLs (API host, any of mp3/wav/ogg/webm) must play in the game, including via the service worker's audio
  caching (cross-origin fetch with CORS `*`).
- The dev/test-host audio URL rewrite (`Utils.getConvertedDevProdURL`, `src/sw-src.js`) only applies to
  `feedthemonster.curiouscontent.org` URLs; other hosts pass through unchanged.
