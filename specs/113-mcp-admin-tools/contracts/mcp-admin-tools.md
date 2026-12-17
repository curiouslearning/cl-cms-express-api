# Contract: MCP admin tools (#113)

All eleven: `requires: admin` (an `edit` token whose owner is an admin, read on every call). Hidden from `tools/list`
for every other caller; a call by one is `FORBIDDEN`. Every call logs one `mcp tool write` line.

| Tool | Input | Output | Annotations (readOnly, destructive, idempotent) | Write-log subject |
|---|---|---|---|---|
| `apps_create` | `{ name, url, engineSlug?, definition? }` | `App` | false, false, false | `appId` |
| `apps_update` | `{ appId, name?, url?, engineSlug? (null unlinks) }` | `App` | false, false, false | `appId` |
| `apps_delete` | `{ appId }` | `{ appId, deleted: true }` | false, true, false | `appId` |
| `apps_check_schema` | `{ appId, definition }` | `CheckResult` | false, false, true | `appId` |
| `apps_import_schema` | `{ appId, from: "upload", schema }` or `{ appId, from: "app-url" }` | `ImportResult` | false, false, true | `appId` |
| `apps_save_schema_version` | `{ appId, definition, baseRevision (null for a first), importedFrom? }` | `SchemaVersion` + `created` | false, false, false | `appId` |
| `apps_activate_schema_version` | `{ appId, revision }` | `SchemaVersion` | false, false, false | `appId` |
| `requirements_save` | `{ engineSlug, coreSlug?, note?, rules, baseRevision? }` | requirements version | false, false, false | `engineSlug`, `coreSlug` |
| `requirements_dry_run` | `{ engineSlug, coreSlug?, language, rules }` | the check (as `requirements_check`) | false, false, true | `engineSlug`, `coreSlug` |
| `requirements_import` | `{ engineSlug, coreSlug?, file: { formatVersion: 1, note?, rules } }` | requirements version + `created` | false, false, false | `engineSlug`, `coreSlug` |
| `requirements_activate` | `{ engineSlug, coreSlug?, revision }` | requirements version | false, false, false | `engineSlug`, `coreSlug` |

Requirements version: `{ engineSlug, coreSlug, revision, note, rules, source, active, savedAt (ISO), savedBy }`, as
`GET /api/requirements/:slug[/cores/:core]/versions/:revision` answers it.

Errors: service 422 → `VALIDATION` (REST's message and details); 409 → `CONFLICT` (REST's details); unknown ids →
`NOT_FOUND` with a next step; a definition or uploaded schema above 5 MB → `VALIDATION`.
