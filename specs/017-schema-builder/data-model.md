# Data model: CMS schema builder

All new tables and columns belong to the `apps` feature (`src/features/apps/apps.schema.ts`). No foreign keys
(spec 008): the repository checks references atomically with each write. Dates use `instant()`. JSON uses `json` (key
order kept). Record types are `$inferSelect` (constitution II).

## Migration `0014_schema_builder` (expand only)

| Change | Kind | Notes |
|---|---|---|
| `app_schema_versions` | new table | immutable versions |
| `app_content_references` | new table | one row per reference in a content |
| `apps.current_schema_id` | new column, `text`, nullable | id of the current version; null = legacy (not imported yet) |
| `app_contents.schema_id` | new column, `text`, nullable | the pinned version; null = legacy content |
| `app_contents.resolved` | new column, `json`, nullable | the resolved document; null when the document has no references |
| `app_contents.resolved_at` | new column, `instant`, nullable | when `resolved` was built; equals `updated_at` when current |

Unchanged and still written (the previous release reads them, R15): `apps.schema` (= current version's compiled
authoring schema), `apps.schema_version` (= its `x-schema-version`), `apps.schema_fetched_at` (deprecated; set by the
deprecated fetch paths, null otherwise), `app_contents.data` (authoring document), `app_contents.schema_version` (the
pinned version's `x-schema-version`).

### `app_schema_versions`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | text (uuid) | no | primary key |
| `app_id` | text | no | the app |
| `revision` | integer | no | 1, 2, … per app |
| `schema_version` | text | no | the definition's `schemaVersion` (`x-schema-version`) |
| `definition` | json | no | contract §2 |
| `compiled` | json | no | authoring schema (contract §5.1) |
| `public_schema` | json | no | public schema (contract §5.2) |
| `warnings` | json | no | the warnings at save time (contract §7), `[]` when none |
| `version_suggestion` | json | no | the `VersionSuggestion` at save time (contract §3.4: bump, suggested, breaking and additive changes against the version it replaced) |
| `source` | text | no | `builder` \| `import-upload` \| `import-app-url` \| `legacy` |
| `source_url` | text | yes | the fetched URL for `import-app-url`; else null |
| `created_at` | instant | no | |
| `created_by` | text | no | email; `system` for `legacy` |

Constraints: `unique (app_id, revision)` `app_schema_versions_app_revision_unique`; `unique (app_id, schema_version)`
`app_schema_versions_app_version_unique` (A2; also serves "an app's versions").

### `app_content_references`

| Column | Type | Null | Notes |
|---|---|---|---|
| `content_id` | text | no | the content |
| `path` | text | no | JSON Pointer of the reference in the authoring document (`/Levels/0/Puzzles/2/prompt/PromptText`) |
| `ref_type` | text | no | `grapheme` \| `word` \| `sound` |
| `target_id` | text | no | grapheme, word or sound id |
| `fingerprint` | text | no | SHA-256 hex of the canonical projection with an empty base (research R12) |

Constraints: primary key `(content_id, path)`; index `app_content_references_target_idx` on `(ref_type, target_id)`
(delete guards and usages).

## Down file `drizzle/down/0014_schema_builder.sql` (016 format)

```sql
-- Down of 0014_schema_builder: schema versions, content references, pinned versions and resolved documents.
-- The previous release does not need them: apps.schema and app_contents.data stay current (spec 017, research R15).
-- On a database where the release has started, app_schema_versions holds the legacy import: --allow-data-loss needed.
-- guard: column app_contents.resolved_at
-- guard: column app_contents.resolved
-- guard: column app_contents.schema_id
-- guard: column apps.current_schema_id
-- guard: table app_content_references
-- guard: table app_schema_versions
ALTER TABLE "app_contents" DROP COLUMN "resolved_at";
--> statement-breakpoint
ALTER TABLE "app_contents" DROP COLUMN "resolved";
--> statement-breakpoint
ALTER TABLE "app_contents" DROP COLUMN "schema_id";
--> statement-breakpoint
ALTER TABLE "apps" DROP COLUMN "current_schema_id";
--> statement-breakpoint
DROP TABLE "app_content_references";
--> statement-breakpoint
DROP TABLE "app_schema_versions";
```

The exact statements follow the generated up in reverse order (the generated file decides the order; the down mirrors
it). Dropping each table drops its constraints and index. `npm test` (016 `migrations.service.feature`) checks the
guards; `npm run test:db` (016 `rollback.db.feature`) proves up → down → up from the catalog.

## Records and patches (`apps.repository.ts`)

- `AppSchemaVersionRecord = typeof appSchemaVersionsTable.$inferSelect`.
- `AppContentReferenceRecord = typeof appContentReferencesTable.$inferSelect`.
- `AppRecord` gains `currentSchemaId: string | null`; `AppContentRecord` gains `schemaId`, `resolved`, `resolvedAt`.
- `AppContentSummaryRecord` = content without `data` and `resolved`.
- `AppContentPatch` adds `schemaId`, `resolved`, `resolvedAt`.

## Repository additions (`AppsRepository`; mock and Postgres pass the same contract scenarios)

| Method | Outcome |
|---|---|
| `listSchemaVersions(appId)` | versions newest first, with the number of contents pinned to each |
| `findSchemaVersion(appId, revision)` / `findSchemaVersionById(id)` | the version or `undefined` |
| `insertSchemaVersion(row without revision, baseRevision: number \| null, legacyFetchedAt?)` | atomic: app exists (`not-found`), current revision = base (`conflict` + current revision), version string free (`version-taken` + its revision), greater than the current version's when there is one (`version-not-greater` + the current string); assigns `revision`; sets `apps.current_schema_id`, `schema`, `schema_version`, `schema_fetched_at`, `updated_at` |
| `insertContent(row, references)` | as today plus the reference rows, atomically |
| `updateContent(id, patch, references?)` | as today; `references`, when given, replace the content's rows atomically |
| `deleteContent(id)` | also deletes its reference rows |
| `deleteApp(id)` | also deletes its versions (still refused while it has contents) |
| `listReferences(contentIds)` | the reference rows of these contents, by content then path |
| `countReferences(targets: { type, id }[])` | distinct contents referencing any of these targets (grapheme delete: the grapheme and its sounds; sound delete: the sound and its grapheme) |
| `findUsages(targets: { type, id }[])` | `{ appId, appName, contentId, contentName, langCode, references: [{ path, type, id }] }` by app name, content name, language; references by path |
| `pinLegacyContents(appId, schemaId, schemaVersion)` | sets `schema_id` on the app's contents with null `schema_id` and that version string; returns the count |

## State rules

- **Current version**: `apps.current_schema_id`; null means legacy (FR-016).
- **Schema outdated** (content): `schema_id` is null, or ≠ the app's `current_schema_id`.
- **Resolved snapshot current**: `resolved` is null (no references), or `resolved_at = updated_at`.
- **References outdated** (content): the snapshot is not current while references exist (`snapshot-stale`), or any
  reference row's target is `missing`, in another language (`wrong-language`), or has a different fingerprint
  (`changed`).
- **Public document** (contract §6.6): `resolved` when not null (current or stale); else `data` when the content has no
  references; else none (409 `CONTENT_NOT_RESOLVED`). "Has references": reference rows exist, or `data` has a value at a
  `reference` node of the pinned version (unpinned: the app's current one).
