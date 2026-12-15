# Data model: Copy content from test to prod

No table or migration changes. The model is the copy plan and the bundle.

## Copy plan

Moved tables, in load order (a parent before its children). "Language" says how a row belongs to a language, for
`--exclude-language` and the per-language counts. "Files" are columns holding uploads-store keys.

| Table | Language | Files |
|---|---|---|
| `languages` | `code` | |
| `graphemes` | `language_code` | `image_key` |
| `phonemes` | `language_code` | |
| `grapheme_sounds` | parent `graphemes` via `grapheme_id` | `audio_key` |
| `words` | `language_code` | `audio_key` |
| `word_segments` | parent `words` via `word_id` | |
| `syllables` | `language_code` | `audio_key` |
| `sentences` | `language_code` | `audio_key` |
| `ui_texts` | `language_code` | `audio_key` |
| `library_assets` | `language_code` | |
| `library_snapshots` | `language_code` | |
| `library_snapshot_items` | parent `library_snapshots` via `snapshot_id` | |
| `engine_slugs` | none | |
| `core_slugs` | none | |
| `engines` | none | |
| `cores` | none | |
| `content_items` | `lang_code` (`''` = none) | `storage_key`, `icon_storage_key`; plus public pack and icon |
| `content_item_versions` | `lang_code` (`''` = none) | |
| `apps` | none | |
| `app_schema_versions` | none | |
| `app_schema_activations` | none | |
| `app_contents` | `lang_code` | |
| `app_content_versions` | parent `app_contents` via `content_id` | |
| `app_content_references` | parent `app_contents` via `content_id` | |
| `language_app_overrides` | `lang_code` | |

Left behind (reason): `users` (staff are invited on prod), `sessions`, `mcp_tokens`, `mcp_oauth_clients`,
`mcp_oauth_codes`, `mcp_oauth_grants` (credentials), `upload_claims`, `pending_pack_deletions` (upload bookkeeping),
`previews` (short-lived), `revisions` (prod publishes its own), `publishing_state`, `manifests` (old model),
`engine_requirement_versions`, `requirement_activations` (CLT-129 POC; not in the issue's list).

## Bundle manifest (`bundle.json`)

| Field | Type | Rule |
|---|---|---|
| `format` | `"cl-cms-content-bundle"` | exact |
| `version` | `1` | exact |
| `createdAt` | ISO date-time | |
| `source.deployment` | string or null | the source's marker |
| `source.head` | string | the source's schema head (a migration tag) |
| `excludedLanguages` | string[] | sorted |
| `tables[]` | `{ name, rows, sha256 }` | one per moved table, plan order; `sha256` of `tables/<name>.json` |
| `files[]` | `{ store: "uploads" \| "content", key, bytes, contentType, sha256 }` | sorted by store, key |
| `missing[]` | `{ store, key, table }` | only with `--allow-missing` |

## Reports

- **Export**: per table rows; files and bytes per store; missing files; the bundle folder.
- **Load**: dry run or applied; per table rows to write; files to write, already present (same checksum), conflicts.
- **Verify**: per table `bundle` vs `target`; per language the same, summed over its tables; per file `ok`,
  `missing` or `differs`; the bundle's missing list; a summary line `verify: ok` or `verify: N difference(s)`.
