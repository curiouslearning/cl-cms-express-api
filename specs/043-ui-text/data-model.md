# Data model: UI text in the language library

## Table `ui_texts` (migration `0033_ui_texts`)

| Column | Type | Null | Meaning |
|---|---|---|---|
| `id` | text | no, primary key | Also the id of its `library_assets` row |
| `language_code` | text | no | The language |
| `ui_key` | text | no | The app's key, for example `common.tryAgain` |
| `text` | text | no | Exactly as written, spaces at the ends kept |
| `position` | integer | yes | English only: its place in the imported file (0, 1, …); null for a translation |
| `source_text` | text | yes | A translation: the English it was made from or last approved against; null for English |
| `approved_at` | timestamptz(3) | yes | A translation: when it was approved; null while a draft |
| `approved_by` | text | yes | A translation: the approver's email; null while a draft |
| `audio_key` | text | yes | `ui-texts/<id>/audio.<ext>`; null without a recording |
| `audio_type` | text | yes | The recording's content type |
| `audio_fingerprint` | text | yes | The recording's fingerprint |
| `audio_bytes` | integer | yes | The recording's size |
| `created_at`, `updated_at` | timestamptz(3) | no | Approval does not change `updated_at` |

Constraint: `ui_texts_language_key_unique` on (`language_code`, `ui_key`). No foreign key, as for the other library
tables: the language is checked in the same transaction (the language lock), and the language delete guard counts
the rows.

Down (`drizzle/down/0033_ui_texts.sql`): `DROP TABLE "ui_texts"`, with `-- guard: table ui_texts`, so `db:rollback`
needs `--allow-data-loss` once a row exists. The `library_assets` rows of type `ui_text` stay; the down file gives
the `delete` to run by hand.

## Registry row (`library_assets`)

As for every library asset: `id` (the UI text's), `language_code`, `asset_type` = `ui_text`, `key`
`<language>.ui_text.<app key, dots as dashes, lower case>` (a suffix `-2`, `-3`… when taken; never reused), the text,
the content fingerprint (from the app key and the text) and the audio fingerprint. Rewording and recordings change
it; approval and a new position leave it as it was.

## States of a translation

Worked out on each read from the row and the English now (no column holds it):

```text
no row for the key in the language                 → missing
source_text ≠ the English now (or no English)      → outOfDate   (wins)
approved_at set                                    → approved
otherwise                                          → draft
```

| Event | Effect |
|---|---|
| A translation is created (page or MCP) | draft; `source_text` = the English now |
| Its text is reworded (page or MCP) | draft; `approved_*` cleared; `source_text` = the English now |
| It is saved with the same text | nothing |
| An editor approves it from a session | approved; `approved_at`, `approved_by` set; `source_text` = the English now; `updated_at` kept |
| The import changes its English | outOfDate, until reworded (draft) or approved as is (approved) |
| It is deleted | missing; its recording is deleted |

English rows have no state (`null`), no `source_text` and cannot be approved.

## Views (API answers)

- **UiText**: `id`, `key`, `uiKey`, `languageCode`, `text`, `sourceText`, `state`, `approvedAt`, `approvedBy`,
  `hasAudio`, `createdAt`, `updatedAt`.
- **UiTextImport**: `languageCode` (`en`), `total`, `added[] {uiKey, text}`, `changed[] {uiKey, from, to}`,
  `unchanged`, `notInFile[] {uiKey, text}`, `applied`.
- **UiTextAudit**: `sourceLanguage`, `total`, `languages[] {languageCode, displayName, counts {missing, draft,
  outOfDate, approved}, keys {missing[], draft[], outOfDate[]}}`.
- **UiTextExport** (service): `fileName` (`<code>.json`), `text`; the route sends the text as an attachment.
- **UiTextsToTranslate** (MCP): `language`, `sourceLanguage`, `total`, `counts`, `items[] {uiKey, state, english,
  text, writtenFor, note?}`, plus the tool's `rules`.

## Library counts

The library summary and snapshots gain the `ui_text` type. In the summary its `missingAudio` is always 0. The
language delete guard counts `ui_texts` rows (Postgres `countLibraryRows`, the module's `countForLanguage`, the mock
repositories).
