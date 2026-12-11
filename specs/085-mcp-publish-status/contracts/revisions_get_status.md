# Contract: `revisions_get_status`

- **Requires**: `read` (any token) · **Annotations**: readOnly=true, destructive=false, idempotent=true

## Input

```json
{ "language": "en" }
```

`language` optional: a language code (trimmed, lower-cased, as `languages_list` gives it). Any other field is
`VALIDATION`; a code that is neither in the CMS, nor live, nor in the pending changes is `NOT_FOUND`.

## Output

```json
{
  "live": { "number": 3, "startedAt": "2026-12-10T08:59:58.000Z", "finishedAt": "2026-12-10T09:00:00.000Z",
            "publishedBy": { "userId": "…", "role": "admin", "active": true }, "rollbackOf": null,
            "summary": { "languageCount": 1, "appCount": 1 }, "warnings": [] },
  "running": null,
  "languages": [
    { "langCode": "en", "live": { "revision": 3, "appIds": ["ftm::en"] }, "pendingChange": null }
  ],
  "pending": { "comparedTo": { "number": 3, "rollbackOf": null }, "summary": { "languageCount": 1, "appCount": 1 },
               "anythingToPublish": false, "changes": [], "problems": [] },
  "pendingError": null
}
```

`languages[].pendingChange` is the kind of the preview's `LanguageChange` for the language (`added`, `dropped`,
`changed`); the change itself (`reason`, `fields`, `apps`, `order`) is in `pending.changes`. `running`
is `{ number, startedAt, releasesAt, startedBy }`. When the preview fails with an API error, `pending` is null and
`pendingError` is `{ code, message }`.
