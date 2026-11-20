# API contract: revisions (spec 032, CLT-209)

Documented in `docs/openapi.yaml` (tag `revisions`). For `cl-cms-app` (CLT-211).

## `POST /api/revisions` — publish (operationId `createRevision`)

- Security: `cookieAuth` only (session-only; bearer tokens get 403). `x-roles: [admin, user]`.
- Body: the client sends **no body or `{}`** as `application/json`. Any field → `400 VALIDATION_ERROR`; a body that
  is not JSON (any other `Content-Type`) → `415 UNSUPPORTED_MEDIA_TYPE`.
- Runs synchronously; answers when done.

`201 Created`, `Location: /api/revisions/live`:

```json
{
  "number": 4,
  "state": "published",
  "startedBy": "editor@curiouslearning.org",
  "startedAt": "2026-11-20T09:30:00.000Z",
  "finishedAt": "2026-11-20T09:30:02.000Z",
  "summary": { "languageCount": 2, "appCount": 3 },
  "warnings": []
}
```

Second example (the CDN cache could not be cleared; still published):

```json
{
  "number": 5,
  "state": "published",
  "startedBy": "editor@curiouslearning.org",
  "startedAt": "2026-11-20T10:00:00.000Z",
  "finishedAt": "2026-11-20T10:00:02.000Z",
  "summary": { "languageCount": 2, "appCount": 3 },
  "warnings": [{ "code": "CDN_PURGE_FAILED", "message": "The CDN cache could not be cleared: timeout" }]
}
```

Errors (envelope `{ "error": { "code", "message", "details?" } }`). **Carries the failed revision number**
(`details.revision`): every 422 and 503 below, and `PUBLISH_TAKEN_OVER`. `PUBLISH_RUNNING` carries the **running**
revision's number (`details.number`); no revision was created for the refused request. 400/401/403 create no revision.

| Status | Code | `details` |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | issues |
| 401 | `UNAUTHENTICATED` | — |
| 403 | `FORBIDDEN` | — ("This action requires a signed-in session" for bearer tokens; role message for contributors) |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | — (a body that is not `application/json`) |
| 409 | `PUBLISH_RUNNING` | `{ "number": 3, "startedBy": "…", "startedAt": "…", "releasesAt": "…" }` |
| 409 | `PUBLISH_TAKEN_OVER` | `{ "revision": 4, "written": ["static/v2/languages/en.json"], "indexWritten": false }` |
| 422 | `NOTHING_TO_PUBLISH` | `{ "revision": 4 }` — message "Nothing to publish: make at least one language Active and give it an app whose packs are ready." |
| 422 | `MISSING_FILES` | `{ "revision": 4, "missing": [{ "path": "static/packs/<id>/manifest.json", "kind": "lang-pack", "langCode": "es", "appId": "ftm::es", "engine": "ftm", "packId": "<id>" }] }` — message ends "Re-upload the pack in the Library." |
| 422 | `V2_INVALID_FILE` | `{ "revision": 4, "file": "static/v2/languages/es.json", "issues": [{ "field": "/apps/0/title", "message": "…", "langCode": "es" }] }` — index issues have no `langCode` (show a generic message) |
| 503 | `STORAGE_UNAVAILABLE` | `{ "revision": 4 }` |
| 503 | `PUBLISH_WRITE_FAILED` | `{ "revision": 4, "failedPath": "static/v2/languages/es.json", "written": ["static/v2/languages/en.json"], "liveChanged": true }` — message "Publish stopped part-way: 1 language(s) were already updated for app users. Publish again to finish." |
| 503 | `PUBLISH_INTERRUPTED` | `{ "revision": 4, "written": [], "liveChanged": false }` — message "The server is restarting. Publish again in a minute." |

`kind` is one of `lang-pack`, `engine-pack`, `core-pack` (book apps), `icon`.

## `GET /api/revisions/live` — live status (operationId `getLiveRevision`)

- Security: session or bearer (global). `x-roles: [admin, user, contributor]`.

`200 OK`:

```json
{
  "live": { "number": 3, "state": "published", "startedBy": "…", "startedAt": "…", "finishedAt": "…",
            "summary": { "languageCount": 2, "appCount": 3 }, "warnings": [] },
  "running": { "number": 4, "startedBy": "…", "startedAt": "…", "releasesAt": "…" }
}
```

`live` is null when nothing was published; `running` is null when no publish started in the last 10 minutes is
running. `401 UNAUTHENTICATED` when not signed in.
