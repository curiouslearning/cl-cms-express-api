# Contract: `/api/activity-library` (CLT-132)

Shared by the API (this repository) and the web follow-up (`cl-cms-react-app`). Mounted `signed-in`: a session or a
bearer token; every role (admin, user, contributor). GET only. Types: [data-model.md](../data-model.md).

| Operation | operationId | Answer | Errors |
|---|---|---|---|
| `GET /api/activity-library` | `getActivityLibrary` | 200 `ActivityLibrary` | 401 |
| `GET /api/activity-library/{engine}` | `getActivityLibraryEngine` | 200 `ActivityEngineDetail` | 400 bad slug, 401, 404 unknown engine |
| `GET /api/activity-library/{engine}/languages/{code}?book=` | `getActivityLibraryLanguage` | 200 `ActivityLangDetail` | 400 bad slug/code/book, 401, 404 no such lang slot |

Errors use the API's error body (`{ "error": { "code", "message" } }` as elsewhere).

## Example: tree (seeded mock data, abridged)

```json
{
  "engines": [
    {
      "slug": "crwp", "title": "Curious Reader", "kind": "book-player", "initialized": true,
      "engine": { "count": 1, "newest": { "id": "…", "version": 1, "…": "…" } },
      "books": [
        { "slug": "my-family", "title": "My Family", "initialized": true,
          "core": { "count": 1, "newest": { "version": 1 } },
          "languages": [{ "langCode": "sw", "languageDisplayName": "Swahili", "lang": { "count": 2, "newest": { "version": 2 } } }] },
        { "slug": "the-cat", "title": "The Cat", "…": "…" }
      ],
      "languages": []
    },
    { "slug": "ftm", "title": "Feed The Monster", "kind": "game", "books": [], "languages": ["en v2", "fr v2", "es v1 …"] },
    { "slug": "letter-trace", "title": "letter-trace", "kind": "game", "initialized": false,
      "engine": { "count": 0, "newest": null }, "books": [], "languages": [] }
  ]
}
```

## Example: lang tier

`GET /api/activity-library/ftm/languages/en`

```json
{
  "engine": { "slug": "ftm", "title": "Feed The Monster", "kind": "game" },
  "book": null,
  "language": { "code": "en", "displayName": "English" },
  "versions": [{ "version": 2, "…": "…" }, { "version": 1, "…": "…" }],
  "app": { "appKey": "ftm", "state": "on", "title": "Feed The Monster", "visible": false, "problems": ["…"], "packs": [] },
  "library": { "appId": "ftm::en", "engine": "ftm", "book": null, "title": "Feed The Monster", "status": "blocking", "message": null, "rules": ["…"] }
}
```

## Writes the page uses (unchanged, not part of this feature)

| Action | Route | Who |
|---|---|---|
| Upload a ZIP | `POST /api/content-items` | every signed-in role (spec 003, D1) |
| Engine settings | `PATCH /api/engines/{slug}` | editors |
| Version notes | `PATCH /api/content-items/{id}` | editors |
| Delete a version | `DELETE /api/content-items/{id}` | editors |
| App state / title in a language | `PUT /api/languages/{code}/apps/{appKey}/state` / `title` | editors |
| Preview & play | `POST /api/content-items/{id}/previews` | every signed-in role |
