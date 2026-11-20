# API contract: revisions (spec 032, CLT-209)

Documented in `docs/openapi.yaml` (tag `revisions`). For `cl-cms-app`.

## `POST /api/revisions` — publish (operationId `createRevision`)

- Security: `cookieAuth` only (session-only; bearer tokens get 403). `x-roles: [admin, user]`.
- Body: none, or `{}`. Any field → `400 VALIDATION_ERROR`.
- Runs synchronously; answer when done.

`201 Created`, `Location: /api/revisions/live`:

```json
{
  "number": 4,
  "state": "published",
  "startedBy": "editor@curiouslearning.org",
  "startedAt": "2026-11-20T09:30:00.000Z",
  "finishedAt": "2026-11-20T09:30:02.000Z",
  "summary": { "languageCount": 2, "appCount": 3 },
  "warnings": [{ "code": "CDN_PURGE_FAILED", "message": "The CDN cache could not be cleared: …" }]
}
```

Errors (envelope `{ "error": { "code", "message", "details?" } }`):

| Status | Code | `details` |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | issues |
| 401 | `UNAUTHENTICATED` | — |
| 403 | `FORBIDDEN` | — ("This action requires a signed-in session" for bearer tokens; role message for contributors) |
| 409 | `PUBLISH_RUNNING` | `{ "number": 3, "startedBy": "…", "startedAt": "…" }` |
| 422 | `NOTHING_TO_PUBLISH` | `{ "revision": 4 }` |
| 422 | `MISSING_FILES` | `{ "revision": 4, "missing": [{ "path": "static/packs/<id>/manifest.json", "langCode": "es", "appId": "ftm::es" }] }` |
| 422 | `V2_INVALID_FILE` | `{ "revision": 4, "file": "static/v2/index.json", "issues": [{ "path": "/languages/0/nativeName", "message": "…" }] }` |
| 503 | `STORAGE_UNAVAILABLE` | `{ "revision": 4 }` |
| 503 | `PUBLISH_WRITE_FAILED` | `{ "revision": 4, "failedPath": "static/v2/languages/es.json", "written": ["static/v2/languages/en.json"] }` |

## `GET /api/revisions/live` — live status (operationId `getLiveRevision`)

- Security: session or bearer (global). `x-roles: [admin, user, contributor]`.

`200 OK`: `{ "live": <Revision> }` (shape above, state always `published`) or `{ "live": null }`.

`401 UNAUTHENTICATED` when not signed in.
