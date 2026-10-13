# Apps API as implemented (for cl-cms-app)

Base: the API origin. Errors always use `{ "error": { "code", "message", "details"? } }`. Every route with a path
parameter can answer 400 for a malformed id or escape. Dates are ISO 8601 strings. Signed in = session cookie or
bearer token. Roles: admin = `admin`; editor = `admin` or `user`; any = `admin`, `user`, `contributor`.

| Method | Path | Roles | Request | Success | Errors |
|---|---|---|---|---|---|
| GET | `/api/apps` | any | — | 200 `AppSummary[]` by name | 401 |
| POST | `/api/apps` | admin | `{ name, url, schema }` | 201 `App` + `Location: /api/apps/{id}` | 400, 401, 403, 409 (name), 413 |
| GET | `/api/apps/{id}` | any | — | 200 `App` | 400, 401, 404 |
| PATCH | `/api/apps/{id}` | admin | any of `{ name, url, schema }` | 200 `App` | 400, 401, 403, 404, 409, 413 |
| DELETE | `/api/apps/{id}` | admin | — | 204 | 400, 401, 403, 404, 409 (has contents) |
| GET | `/api/apps/{id}/contents?lang=<code>` | any | `lang` optional | 200 `AppContentSummary[]` | 400, 401, 404 (app) |
| POST | `/api/apps/{id}/contents` | editor | `{ name, langCode, data }` | 201 `AppContent` + `Location` | 400, 401, 403, 404 (app), 409, 413, 422 |
| GET | `/api/apps/{id}/contents/{contentId}` | any | — | 200 `AppContent` | 400, 401, 404 |
| PATCH | `/api/apps/{id}/contents/{contentId}` | editor | any of `{ name, langCode, data }` | 200 `AppContent` | 400, 401, 403, 404, 409, 413, 422 |
| DELETE | `/api/apps/{id}/contents/{contentId}` | editor | — | 204 | 400, 401, 403, 404 |
| GET | `/api/public/contents/{contentId}` | none | — | 200 the raw `data` document | 400, 404 |

Shapes:

- `AppSummary` = `{ id, name, url, schemaVersion, contentCount, createdAt, updatedAt }`
- `App` = `AppSummary` + `{ schema, createdBy }`
- `AppContentSummary` = `{ id, appId, name, langCode, schemaVersion, createdAt, updatedAt, publicUrl }`
- `AppContent` = `AppContentSummary` + `{ data, createdBy, updatedBy }`

Rules:

- `name`: trimmed, 1–100. `url`: absolute http(s), ≤ 2048. `schema`: a JSON object with a non-empty string
  `x-schema-version` that compiles (Ajv 2020-12, strict); otherwise 400 `VALIDATION_ERROR`,
  `details: [{ path: ["schema"], message }]`. Unknown body fields → 400.
- `langCode`: an existing language, else 400 `VALIDATION_ERROR`, `details: [{ path: ["langCode"], message }]`.
- `data`: a JSON object validated against the app's current schema on POST and on every PATCH (even without
  `data`); success stamps `schemaVersion` = the app's. Failure: **422**
  `{ "error": { "code": "CONTENT_INVALID", "message": "Content does not match the app schema 1.0.0 (2 problems)", "details": [{ "path": "/", "message": "must have required property 'title'" }, { "path": "/Levels/0/LevelMeta", "message": "..." }] } }`
  (`path` = JSON Pointer, `/` for the root; at most 50 entries).
- App `PATCH` with a new schema changes `schemaVersion`; existing contents keep theirs (show "outdated" when
  `content.schemaVersion !== app.schemaVersion`).
- Bodies under `/api/apps` may be up to 5 MB (413 `PAYLOAD_TOO_LARGE` above).
- Public: no credentials, `Access-Control-Allow-Origin: *` (no credentials header), `Cache-Control: no-store`; 404
  in the envelope when unknown.
- Launch URL: `app.url + (app.url.includes('?') ? '&' : '?') + 'content=' + encodeURIComponent(content.publicUrl)`.
  `publicUrl` = `<PUBLIC_API_BASE or request origin>/api/public/contents/<id>`.
