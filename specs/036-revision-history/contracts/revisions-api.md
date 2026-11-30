# API contract: revision history, preview and rollback (spec 036, CLT-220)

Adds to spec 032's contract (`specs/032-revisions/contracts/revisions-api.md`). Documented in `docs/openapi.yaml`,
tag `revisions`. For the CMS app ticket CLT-222.

Every revision object now has `rollbackOf` (number or null). `POST /api/revisions` now answers
`Location: /api/revisions/{number}`.

## `GET /api/revisions` — history (operationId `listRevisions`)

Signed in (session or bearer), `x-roles: [admin, user, contributor]`. Query `limit` 1–200 (default 50), `offset` ≥ 0.

```json
{ "items": [ { "number": 3, "state": "published", "startedBy": "editor@curiouslearning.org",
               "startedAt": "…", "finishedAt": "…", "summary": { "languageCount": 2, "appCount": 3 },
               "warnings": [], "rollbackOf": 1, "error": null },
             { "number": 2, "state": "failed", "…": "…", "summary": null, "rollbackOf": null,
               "error": { "code": "MISSING_FILES", "message": "…" } } ],
  "total": 3, "limit": 50, "offset": 0 }
```

## `GET /api/revisions/{number}` — one revision (operationId `getRevision`)

Signed in, `x-roles: [admin, user, contributor]`. `?include=json` is **admin only** (else `403 FORBIDDEN`).
`200`: a history item plus `files: [{ "path": "static/v2/languages/es.json" }, …, { "path": "static/v2/index.json" }]`
in write order; with `include=json` each file also has `json`. `400` malformed number or `include`; `404 NOT_FOUND`.

## `GET /api/revisions/preview` — preview (operationId `previewRevision`)

Signed in, `x-roles: [admin, user, contributor]`. Writes nothing, records nothing.

```json
{ "comparedTo": { "number": 3, "rollbackOf": 1 },
  "summary": { "languageCount": 2, "appCount": 3 },
  "anythingToPublish": true,
  "changes": [
    { "langCode": "en", "change": "dropped", "reason": "not-active", "fields": [], "order": null,
      "apps": [ { "appId": "ftm::en", "title": "Feed the Monster", "change": "dropped", "titleChange": null, "packs": [], "fields": [] } ] },
    { "langCode": "es", "change": "changed", "reason": null, "fields": [], "order": { "from": ["a::es", "b::es"], "to": ["b::es", "a::es"] },
      "apps": [ { "appId": "ftm::es", "title": "Alimenta", "change": "changed", "titleChange": { "from": "FTM", "to": "Alimenta" },
                  "packs": [ { "kind": "lang", "from": { "id": "…", "version": 2 }, "to": { "id": "…", "version": 3 } } ], "fields": [] } ] } ],
  "problems": [ { "langCode": "es", "appId": "cr::es", "problem": { "code": "pack-not-ready", "pack": { "id": "…", "kind": "lang", "version": 1 } } } ] }
```

`422 V2_INVALID_FILE` when the generator refuses the data (no `details.revision`).

## `POST /api/revisions/{number}/rollback` — rollback (operationId `rollbackRevision`)

`cookieAuth` only (session-only; bearer → 403 session message, before the role check). `x-roles: [admin, user]`. No
body. `201`, `Location: /api/revisions/{new number}`, a `Revision` with `rollbackOf` and possibly warnings
`RESTORED_INACTIVE_LANGUAGE` (`langCode`) and `CDN_PURGE_FAILED`.

| Status | Code | When (no revision created unless noted) |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | number not a positive integer |
| 401/403 | `UNAUTHENTICATED` / `FORBIDDEN` | as publish |
| 404 | `NOT_FOUND` | no such revision |
| 409 | `ROLLBACK_TARGET_NOT_PUBLISHED` | target failed or running; `details { number, state }` |
| 409 | `ROLLBACK_TARGET_LIVE` | target is the live revision; `details { number }` |
| 409 | `PUBLISH_RUNNING` | as publish |
| 422 | `MISSING_FILES`, `V2_INVALID_FILE` | recorded as a failed revision with `rollbackOf` |
| 503 / 409 | `STORAGE_UNAVAILABLE`, `PUBLISH_WRITE_FAILED`, `PUBLISH_INTERRUPTED`, `PUBLISH_TAKEN_OVER` | as publish |
