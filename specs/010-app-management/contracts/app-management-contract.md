# App management — cross-project contract

Status: draft v1 (2026-10-13). Owner: orchestrator. Projects: `ftm-cms/` (FTM fork), `cl-cms-express-api/`, `cl-cms-app/`.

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
Reference schema: `ftm-cms/content-schema.json` (commit de2234a1, x-schema-version 1.0.0).

### Endpoints
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/apps` | any signed-in | `[{id,name,url,schemaVersion,contentCount,createdAt,updatedAt}]` by name |
| POST | `/apps` | admin | `{name,url,schema}` → 201 full app. 400 invalid, 409 duplicate name |
| GET | `/apps/:id` | any signed-in | full app incl. `schema`. 404 |
| PATCH | `/apps/:id` | admin | any of `{name,url,schema}`. Existing contents are NOT re-validated; they keep their own `schemaVersion` |
| DELETE | `/apps/:id` | admin | 409 if it still has contents, 204 otherwise |
| GET | `/apps/:id/contents?lang=<code>` | any signed-in | list without `data`: `{id,appId,name,langCode,schemaVersion,createdAt,updatedAt}`. `lang` optional filter |
| POST | `/apps/:id/contents` | editor roles | `{name,langCode,data}`. `data` validated against the app schema → 422 with `errors:[{path,message}]` inside the project's error envelope. 201 full content |
| GET | `/apps/:id/contents/:contentId` | any signed-in | full content incl. `data` |
| PATCH | `/apps/:id/contents/:contentId` | editor roles | any of `{name,langCode,data}`; revalidates `data` and stamps the current app schemaVersion |
| DELETE | `/apps/:id/contents/:contentId` | editor roles | 204 |
| GET | `/public/contents/:contentId` | **none** | returns the raw `data` document only. CORS `Access-Control-Allow-Origin: *`, `Cache-Control: no-store`. 404 JSON when unknown |

Launch URL (built by the frontend): `${app.url}?content=${encodeURIComponent(<API origin + prefix>/public/contents/<id>)}`.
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
- Create/edit app (admin): name, url, schema JSON file upload (shows the parsed `x-schema-version` before saving).
- `/apps/:id`: app details, read-only schema viewer with download, and a contents table with a **language filter**
  (`?lang=`). Each row has an "outdated" badge when `content.schemaVersion !== app.schemaVersion`, plus Edit, Delete and **Launch**.
- Content create/edit (editor roles): name, language select, JSON editor (textarea + "load from file"). Show 422
  `errors[]` as a list of `path: message`.
- Launch: `window.open(launchUrl, '_blank', 'noopener,noreferrer')`.
