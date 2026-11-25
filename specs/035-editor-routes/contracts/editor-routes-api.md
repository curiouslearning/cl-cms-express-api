# Contract: Editor routes (spec 035, CLT-213)

All routes need a signed-in user (session or bearer token). Errors use the standard envelope
`{ "error": { "code", "message", "details?" } }`.

## App overrides (mounted at `/api/languages`)

| Method and path | Roles | Body | Success |
| --- | --- | --- | --- |
| `GET /api/languages/{code}/apps` | admin, user, contributor | — | 200 `LanguageAppList` |
| `PUT /api/languages/{code}/apps/{appKey}/state` | admin, user | `{ "state": "on" \| "off" \| "removed" }` | 200 `LanguageAppList` |
| `PUT /api/languages/{code}/apps/{appKey}/title` | admin, user | `{ "title": string \| null }` | 200 `LanguageAppList` |
| `PUT /api/languages/{code}/apps/order` | admin, user | `{ "appKeys": string[] }` | 200 `LanguageAppList` |
| `DELETE /api/languages/{code}/apps/{appKey}/override` | admin, user | — | 204 |

- 400 `VALIDATION_ERROR`: malformed code, app key or body; an order that is not exactly the non-removed apps. An
  order's `details` are the usual validation issues, one per problem: `{ "path": ["appKeys", 2], "message": "\"zz\" is
  not one of the language's apps" }`, `… is named more than once`, or `{ "path": ["appKeys"], "message": "\"ftm\" is
  missing" }`.
- 403: contributor on a write. 404: unknown language; unknown app key (state, title, reset).

`LanguageAppList` (spec 029):

```json
{
  "langCode": "en",
  "visibleCount": 1,
  "apps": [
    {
      "appKey": "ftm", "appId": "ftm::en", "engineSlug": "ftm", "bookSlug": null,
      "state": "on", "title": "Feed The Monster (English)", "defaultTitle": "Feed The Monster",
      "isDefaultTitle": false, "order": 1,
      "packs": [{ "kind": "engine", "id": "…", "version": 2, "size": 300 }],
      "icon": { "path": "static/icons/….png", "size": 2, "sha256": "…" },
      "engine": { "orientation": "landscape", "userType": "child", "cacheable": true, "urlTemplate": "…", "url": "…" },
      "problems": [], "visible": true
    }
  ]
}
```

## Delete one version (mounted at `/api/content-items`)

`DELETE /api/content-items/{id}?force=true|false` — roles admin, user.

- 204: deleted (public files deleted, or kept because an older recent revision uses them).
- 200 (only with `force=true` on a version the live revision uses):
  `{ "item": ContentItem, "publicFilesKept": true, "message": "…Publish again…" }`.
- 400 malformed id or `force`; 403 contributor; 404 unknown id.
- 409 `VERSION_IS_LIVE`, `details: { "liveRevision": 7 }`.

## Clean-up (unchanged routes, new rule)

`GET /api/content-items/superseded` (any signed-in) previews, `DELETE` (admin, user) removes: development versions that
are not among the newest 2 of their slot and that no revision in the last 10 uses; manifest pins play no part. The
`DELETE` also deletes the kept public files that no revision in the last 10 uses any more.
