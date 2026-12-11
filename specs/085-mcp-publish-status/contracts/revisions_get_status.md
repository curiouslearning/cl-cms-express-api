# Contract: `revisions_get_status`

- **Requires**: `read` (any token) · **Annotations**: readOnly=true, destructive=false, idempotent=true

## Input

```json
{ "language": "en" }
```

`language` optional: a language code (trimmed, lower-cased, as `languages_list` gives it). Any other field is
`VALIDATION`; an unknown code is `NOT_FOUND`.

## Output

```json
{
  "live": { "number": 3, "publishedAt": "2026-12-10T09:00:00.000Z", "rollbackOf": null,
            "publishedBy": { "userId": "…", "role": "admin", "active": true },
            "summary": { "languageCount": 1, "appCount": 1 } },
  "running": null,
  "languages": [
    { "langCode": "en", "live": { "revision": 3, "appIds": ["ftm::en"] }, "pending": null }
  ],
  "pending": { "comparedTo": { "number": 3, "rollbackOf": null }, "summary": { "languageCount": 1, "appCount": 1 },
               "anythingToPublish": false, "problems": [] },
  "pendingError": null
}
```

`languages[].pending` is the preview's `LanguageChange` (`change`, `reason`, `fields`, `apps`, `order`). `running`
is `{ number, startedAt, releasesAt, startedBy }`. When the preview fails with an API error, `pending` is null and
`pendingError` is `{ code, message }`.
