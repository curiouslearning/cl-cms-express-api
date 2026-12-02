# Data model: spec 036

## `revisions` (spec 032) — one new column

| Column | Type | Notes |
| --- | --- | --- |
| `rollback_of` | `integer` null | The number of the revision this one restored; null for a publish. No foreign key. |

Migration `0030_revision_rollback_of` (+ down with `-- guard: column revisions.rollback_of`).

`RevisionWarning.code` gains `RESTORED_INACTIVE_LANGUAGE` (stored in the existing `warnings` json, with `langCode`).

## API shapes (not stored)

- `Revision` (+ `rollbackOf: number | null`).
- `RevisionListItem` = `Revision` + `error: { code, message } | null`; page `{ items, total, limit, offset }`.
- `RevisionDetail` = `RevisionListItem` + `files: { path, json? }[]` (`json` only with `include=json`).
- `RevisionPreview` = `{ comparedTo: { number, rollbackOf } | null, summary: { languageCount, appCount },
  changes: LanguageChange[], problems: { langCode, appId, problem }[], anythingToPublish }`.
- `LanguageChange` = `{ langCode, change: added|dropped|changed, reason: not-active|no-visible-apps|deleted|null,
  fields: string[], apps: AppChange[], order: { from: string[], to: string[] } | null }`.
- `AppChange` = `{ appId, title, change: added|dropped|changed, titleChange: { from, to } | null,
  packs: { kind, from: { id, version } | null, to: { id, version } | null }[], fields: string[] }`.
