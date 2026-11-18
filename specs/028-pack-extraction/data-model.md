# Data model: pack extraction (spec 028, CLT-204)

## `content_items` (existing table, `src/features/content-items/content-items.schema.ts`)

Four new nullable columns (migration `0023_content_item_pack_stats`, expand-only). `ContentItemRecord` gains them
through `$inferSelect`; every place that builds a record (fixtures, contract steps, `test/support/api-steps.ts`, the
upload service) sets them.

| Column | Drizzle | Type | Set by | Rule |
| --- | --- | --- | --- | --- |
| `pack_bytes` | `packBytes: bigint('pack_bytes', { mode: 'number' })` | bigint, null | upload | `= manifest.totalBytes` (sum of stored file sizes after rewrites); >= 1 for a new upload |
| `pack_file_count` | `packFileCount: integer('pack_file_count')` | integer, null | upload | `= manifest.files.length`; >= 1 for a new upload |
| `icon_bytes` | `iconBytes: integer('icon_bytes')` | integer, null | lang upload with icon | byte length of the stored icon (<= 2 MB upload limit) |
| `icon_sha256` | `iconSha256: text('icon_sha256')` | text, null | lang upload with icon | 64 lowercase hex |

Not part of the `ContentItem` API response (spec FR-016). The repository interface does not change.

### Hand-off notes for later tickets

- **`packBytes` null = not extracted** (rows from before this feature, until CLT-205; CLT-206 AC5 relies on this). The
  pack `size` in the v2 language file (spec 026 FR-005) is `packBytes`.
- **Icon fields are null** for engine and core packs, and for language packs uploaded without an icon.
- **CLT-205 (backfill)** cannot simply re-run on a half-written pack: writes are create-only. It will need a
  delete-by-prefix (`static/packs/<id>/`), which this ticket does not add (research R16, R17).
- **`patchVersion` is not in the path**: a future rewrite version means a re-upload (new item id) or a later path or
  column change (decision note, research R8).

## Pack manifest (`static/packs/<itemId>/manifest.json`, spec 026 `PackManifest`)

| Field | Value |
| --- | --- |
| `itemId` | the content item id (UUID from `generateId`) |
| `version` | the item version |
| `patchVersion` | `"2"` (the POC rewrite version, research R8) |
| `indexRel` | the POC's `findIndexHtml` result; `""` when none (decision A; schema form research R20) |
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

The ZIP is not copied to the content store. The private uploads store keeps its keys unchanged (`zips/...zip`,
`icons/...png`).

## Entry classification (before any write; first matching row wins)

| # | Entry | Outcome |
| --- | --- | --- |
| 1 | name ends with `/` | skip (folder) |
| 2 | first segment `__MACOSX` | skip |
| 3 | last segment `.DS_Store` or `Thumbs.db` | skip |
| 4 | Unix mode is a symbolic link (`(externalFileAttributes >>> 16) & 0o170000 === 0o120000`, made on Unix) | refuse 400 |
| 5 | encrypted | refuse 400 |
| 6 | breaks `PACK_FILE_PATH_PATTERN` (empty or dot-only segment, control char, `?`, `#`) | refuse 400 |
| 7 | `packFilePath(id, path)` over 1024 bytes UTF-8, or a segment over 255 bytes | refuse 400 |
| 8 | uncompressed size 0 | skip (decision B), name logged at debug |
| 9 | same name as an earlier kept entry | refuse 400 |
| 10 | otherwise | keep |

Absolute names (`/x`, `C:x`), `..` segments and `\` never reach this table: yauzl refuses the whole archive and the
adapter turns it into `ZipEntryError(name, reason)` → 400 naming the entry (research R6).

Then, over the kept entries:

- two paths equal after `normalize('NFC').toLowerCase()` → refuse 400 naming both (decision D);
- count > `PACK_MAX_FILES` (2000) or sum of `uncompressedSize` > `PACK_MAX_BYTES` (300 MiB) → refuse 400 naming the
  limit, the pack's count or size, and the setting (decision C);
- none kept → refuse 400 ("The ZIP has no files to install.").

## Configuration (new settings, `src/config/env.ts`)

| Variable | Default | Rule |
| --- | --- | --- |
| `PACK_MAX_FILES` | `2000` | positive integer; about 3× the largest measured POC pack (707 files, research R0) |
| `PACK_MAX_BYTES` | `314572800` (300 MiB) | positive integer; about 5× the largest measured (≈ 55 MiB); raise when a real pack needs it |
