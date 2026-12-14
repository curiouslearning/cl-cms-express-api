# Contract: the answers that change in #71

Only these answers change. Every other status, code and field of these routes stays as `docs/openapi.yaml` gives it
on `develop` `a3bd5ac`.

## `POST /api/revisions` and `POST /api/revisions/{number}/rollback`

New refusal, after the files are written, when the revision can't be recorded as published:

```json
HTTP/1.1 503
{
  "error": {
    "code": "PUBLISH_NOT_RECORDED",
    "message": "The files were published, but the revision could not be recorded. Publish again to record it.",
    "details": {
      "revision": 7,
      "written": ["static/v2/languages/en.json", "static/v2/languages/es.json"],
      "indexWritten": true,
      "liveChanged": true
    }
  }
}
```

- The revision is recorded `failed` with `{code: "PUBLISH_NOT_RECORDED", message, details}` (the same three), its
  `files` and its `summary`, if that record works; otherwise it stays `running` until the 10-minute rule.
- If the revision is found `published` after all: 201 with it, as a normal publish. If a take-over failed it: 409
  `PUBLISH_TAKEN_OVER` with `indexWritten: true`, as today.
- `docs/openapi.yaml`: `PUBLISH_NOT_RECORDED` joins the Error schema's code list; publish's 503 description and
  rollback's ("as for publish") name it.

## `DELETE /api/users/{email}`

| Case | Before | After |
|---|---|---|
| Deactivated, clean-up works | 204 | 204 |
| Deactivated, clean-up fails | 500 `INTERNAL_ERROR` | 204; a warning in the log names the email |

`deleteUser`'s description adds: if deleting the tokens and sessions fails, the removal still stands (they are refused
anyway, and adding the user again deletes them).

## `DELETE /api/content-items/{id}?force=true`

The 200 body's `publicFilesKept` is the service's value instead of a literal `true`. It is `true` whenever this body
is sent today (research R5). `docs/openapi.yaml`: `publicFilesKept: { type: boolean }`, described as true whenever the
live revision uses the version.

## `PATCH /api/languages/{code}`

| Body | Before | After |
|---|---|---|
| `{}`, or only empty `displayName` / `displayNameNative` | 200, the language; a rebuild is recorded | 200, the language; no rebuild |
| the same, unknown code | 404 | 404 |
| at least one field to change | 200; a rebuild is recorded | unchanged |

Same for the MCP tool `languages_update`. The OpenAPI document doesn't mention the rebuild; it doesn't change.

## `PATCH /api/apps/{id}` with `schema` (deprecated)

Statuses and codes unchanged. What changes is what stays stored after a refusal:

| Refused by | Before | After |
|---|---|---|
| the schema save rules (409 save codes, 422) | nothing stored | nothing stored |
| the app's change at the write (404, 409 name taken, 409 `ENGINE_ALREADY_LINKED`) | the new version stays | nothing stored |

## `PATCH /api/apps/{id}/contents/{contentId}`

Statuses and codes unchanged. A document the previous release last wrote gets no `adopted` version when the PATCH is
refused by the body rule, the language, the schema revision, `basedOnVersionId`, the data, its references, or a taken
name. It still gets one when the refusal comes only at the write (someone else's change in the same instant) or from a
language change alone's own checks. The MCP tool that updates documents calls the same service and follows.
