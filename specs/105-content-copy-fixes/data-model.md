# Data model: Content copy fixes (Git Issue #105)

No table or migration changes. The bundle manifest changes.

## Bundle manifest, version 2 (`bundle.json`)

Version 1 fields (spec 084) plus:

| Field | Type | Meaning |
|---|---|---|
| `version` | `2` | Version 1 is refused (exit 1): export again with this image |
| `source.apiBase` | string or null | The API base the source's resolved URLs start with; null when unknown (then the bundle has no resolved URL) |
| `source.stores.uploads` / `.content` | `{ driver: 'local' \| 'gcs', name }` | The source's stores: bucket name, or the local folder |
| `tables[].digest` | SHA-256 hex | Row digest of the table's rows in the bundle (canonical JSON per row, sorted, joined by `\n`) |

## Moved tables

27, in load order: v1's 25 with `engine_requirement_versions` and `requirement_activations` after `cores` (language:
none, files: none). Left behind: 12 (users, sessions, MCP tokens and OAuth ×3, upload claims, pending pack deletions,
previews, revisions, publishing state, manifests).

## Store description

`{ driver: 'local' | 'gcs', name: string }`: printed `gcs bucket <name>` or `local folder <name>`.
