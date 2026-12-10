# Contract: UI text (REST and MCP)

The exact shapes are in `docs/openapi.yaml` (REST, checked by the contract test) and `docs/mcp-tools.md` (MCP,
checked by the MCP contract test). This page is the overview both repositories build against.

## REST, mounted at `/api/ui-texts` (signed in)

"Any" = any signed-in role; "editor" = admin or user; "session" = a signed-in session, not a bearer token.

| Method and path | Operation | Who | Answer | Refusals |
|---|---|---|---|---|
| `GET /?language=<code>` | `listUiTexts` | any | `UiText[]`: English in its file's order, a translation in the English order; an unknown language has none | 400 |
| `POST /` `{ languageCode, uiKey, text }` | `createUiText` | editor | 201 `UiText` | 400 bad input, unknown language, no English for the key, placeholders; 409 key taken |
| `POST /import/preview` `{ strings }` | `previewUiTextImport` | editor | `UiTextImport` (`applied: false`); writes nothing | 400 bad file, no `en` language |
| `POST /import` `{ strings }` | `importUiTexts` | editor | `UiTextImport` (`applied: true`) | 400 as above; 409 a conflicting write, preview again |
| `GET /audit` | `auditUiTexts` | any | `UiTextAudit` | |
| `GET /export?language=<code>` | `exportUiTexts` | any | the file `<code>.json` as an attachment (`Content-Disposition`), JSON text | 400 unknown language; 409 no English yet |
| `POST /{id}/approval` | `approveUiText` | editor, session | `UiText`, approved | 400 English, placeholders; 403 token or contributor; 404; 409 no English for the key |
| `GET /{id}` | `getUiText` | any | `UiText` | 400 malformed id; 404 |
| `PATCH /{id}` `{ text? }` | `updateUiText` | editor | `UiText` | 400 bad input, placeholders; 404 |
| `DELETE /{id}` | `deleteUiText` | editor | 204; the recording goes too | 404; 409 English with translations |
| `GET /{id}/usages` | `listUiTextUsages` | any | `[]` (games don't use UI text) | 400 malformed id |
| `PUT /{id}/audio` (the file, as for word audio) | `putUiTextAudio` | editor | `UiText` | as for word audio (type and size limits); 404 |
| `GET /{id}/audio` | `getUiTextAudio` | any | the recording's bytes | 404 |
| `DELETE /{id}/audio` | `deleteUiTextAudio` | editor | 204 (idempotent) | 404 |

The import body is the app's English file wrapped: `{ "strings": { "common.tryAgain": "Try again", … } }`.

`UiText`:

```json
{
  "id": "…",
  "key": "fr.ui_text.common-tryagain",
  "uiKey": "common.tryAgain",
  "languageCode": "fr",
  "text": "Réessayez plus tard",
  "sourceText": "Try again later",
  "state": "draft",
  "approvedAt": null,
  "approvedBy": null,
  "hasAudio": false,
  "createdAt": "2026-12-10T…Z",
  "updatedAt": "2026-12-10T…Z"
}
```

`state` is `draft`, `outOfDate` or `approved` for a translation and `null` for English.

## Changes to existing REST answers

- `GET /api/library/summary`: `counts.ui_text` `{ total, missingAudio: 0 }`.
- `GET /api/library/assets?type=ui_text` and `GET /api/library/assets/{id}`: UI text items, detail `{ type: 'ui_text' }`.
- Snapshots: `counts.ui_text`, and UI text items in the snapshot.
- `DELETE /api/languages/{code}`: 409 when the language has UI text.
- Requirement rules: `assetType` `ui_text` is 400 (game types only).

## MCP

| Tool | Scope | Change |
|---|---|---|
| `library_list_ui_text_to_translate` | read | New. `{ language, states? }` → counts and the strings a language needs, in English order, with the rules for a translation |
| `library_get_summary`, `library_list_assets`, `library_get_asset` | read | `ui_text` among the types |
| `library_create_asset`, `library_update_asset`, `library_delete_asset` | edit | `type: 'ui_text'` with `uiKey`, `text`; translations are drafts |
| `library_set_audio`, `library_remove_audio` | edit | UI text recordings |
| `library_upsert_assets` | edit | `type: 'ui_text'` items `{ uiKey, text }`, matched by `uiKey`; English refused |

No tool approves UI text. The tool count goes from 53 to 54.
