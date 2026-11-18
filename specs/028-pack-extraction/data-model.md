# Data model: pack extraction (spec 028, CLT-204)

## `content_items` (existing table, `src/features/content-items/content-items.schema.ts`)

Four new nullable columns (migration `0023_content_item_pack_stats`, expand-only). `ContentItemRecord` gains them
through `$inferSelect`; every place that builds a record (fixtures, contract steps, `test/support/api-steps.ts`, the
upload service) sets them.

| Column | Drizzle | Type | Set by | Rule |
| --- | --- | --- | --- | --- |
| `pack_bytes` | `packBytes: bigint('pack_bytes', { mode: 'number' })` | bigint, null | upload | `= manifest.totalBytes` (sum of stored file sizes after rewrites; spec 026 FR-005 pack `size`); >= 1 for a new upload |
| `pack_file_count` | `packFileCount: integer('pack_file_count')` | integer, null | upload | `= manifest.files.length`; >= 1 for a new upload |
| `icon_bytes` | `iconBytes: integer('icon_bytes')` | integer, null | lang upload with icon | byte length of the stored icon (<= 2 MB upload limit); null without icon |
| `icon_sha256` | `iconSha256: text('icon_sha256')` | text, null | lang upload with icon | 64 lowercase hex; null without icon |

Null means "not extracted" (rows from before this feature, until CLT-205). Not part of the `ContentItem` API response
(spec FR-016). The repository interface does not change (`insert` takes the whole record).

## Pack manifest (`static/packs/<itemId>/manifest.json`, spec 026 `PackManifest`)

| Field | Value |
| --- | --- |
| `itemId` | the content item id (UUID from `generateId`) |
| `version` | the item version |
| `patchVersion` | `"2"` (the POC rewrite version, research R8) |
| `indexRel` | the POC's `findIndexHtml` result; `""` when none (Needs Miguel A, default) |
| `files[]` | one per stored file: `path` (the entry name), `size`, `md5`, `sha256` (lowercase hex, of the stored bytes); sorted by `path`, code-unit order |
| `totalBytes` | sum of `files[].size` |

Serialized with `JSON.stringify(manifest)` (no indentation, as the POC), `application/json`, the immutable
Cache-Control, written last with `ifAbsent`.

## Content store objects written per upload

| Key (built by) | When | Content-Type | Cache-Control |
| --- | --- | --- | --- |
| `packFilePath(id, path)` | every kept entry | by extension (contracts/extract-pack.md) | `public, max-age=31536000, immutable` |
| `packManifestPath(id)` | after all files | `application/json` | same |
| `iconPath(id)` | lang upload with icon | `image/png` | same |

The private uploads store keeps its keys unchanged (`zips/...zip`, `icons/...png`).

## Entry classification (before any write)

| Entry | Outcome |
| --- | --- |
| name ends with `/` | skip (folder) |
| first segment `__MACOSX` | skip |
| last segment `.DS_Store` or `Thumbs.db` | skip |
| uncompressed size 0 | skip (Needs Miguel B, default) |
| absolute (`/...`), drive letter (`C:...`), a `..` segment | fail 400, naming the entry |
| Unix mode is a symbolic link (`(externalFileAttributes >>> 16) & 0o170000 === 0o120000`) | fail 400 |
| breaks `PACK_FILE_PATH_PATTERN` (empty or dot-only segment, `\`, control char, `?`, `#`) | fail 400 |
| encrypted | fail 400 |
| same name as an earlier kept entry | fail 400 |
| otherwise | keep |

No kept entry → fail 400 ("the ZIP holds no file").
