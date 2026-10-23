# Data model: CMS schema builder

All new tables and columns belong to the `apps` feature (`src/features/apps/apps.schema.ts`). No foreign keys
(spec 008): the repository checks references atomically with each write. Dates use `instant()`. JSON uses `json` (key
order kept). Record types are `$inferSelect` minus internal columns such as `seq` (constitution II).

Revised for spec session 4 (D10–D14): an **active** schema version per app, an insert-only activation log, and
**content versions** (the pinned version, the resolved document and the references move from the content row to its
versions). The content row keeps the columns the previous release reads, as a **mirror** of the served content version.

## Migration `0014_schema_builder` (expand only)

| Change | Kind | Notes |
|---|---|---|
| `app_schema_versions` | new table | immutable schema versions |
| `app_schema_activations` | new table | insert-only activation log (D10 audit) |
| `app_content_versions` | new table | immutable content versions (D11) |
| `app_content_references` | new table | one row per reference in a **live** content version |
| `apps.active_schema_id` | new column, `text`, nullable | the active version; null = legacy (not imported yet) |
| `app_contents.synced_at` | new column, `instant`, nullable | the `updated_at` this release wrote with the mirror; null = never written by this release |

Unchanged and still written (the previous release reads them, R15): `apps.schema` (= the **mirror** of the active version's compiled authoring schema: the compiled schema without its `x-cms-ref` annotations (T022), which the previous release's strict Ajv does not know; the `{ type, id }` reference objects keep the keywords that validate them; API
responses serve the full compiled schema), `apps.schema_version` (= its `x-schema-version`), `apps.schema_fetched_at` (deprecated; set by the
deprecated fetch paths, null otherwise), and on `app_contents` the **mirror**: `data` (the authoring document of the
served content version, else of the newest live version) and `schema_version` (that version's `x-schema-version`),
plus `name`, `lang_code`, `updated_at`, `updated_by` as today.

One migration for the whole feature (T001); 016's rules apply: a guarded down file, checked by `npm test`
(`migrations.service.feature`), and the up → down → up round trip of `npm run test:db` (`rollback.db.feature`), which
walks every migration in the journal, so 0014 is covered without a feature-specific test.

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
| `version_suggestion` | json | no | the `VersionSuggestion` at save time (contract §3.4, against the then-latest version) |
| `source` | text | no | `builder` \| `import-upload` \| `import-app-url` \| `legacy` |
| `source_url` | text | yes | the fetched URL for `import-app-url`; else null |
| `created_at` | instant | no | |
| `created_by` | text | no | email; `system` for `legacy` |

Constraints: `unique (app_id, revision)` `app_schema_versions_app_revision_unique`; `unique (app_id, schema_version)`
`app_schema_versions_app_version_unique` (A2; also serves "an app's versions"). The latest version is the row with the
highest `revision` of the app.

### `app_schema_activations`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | text (uuid) | no | primary key |
| `app_id` | text | no | the app |
| `schema_id` | text | no | the activated version |
| `revision` | integer | no | its revision (denormalised for the log) |
| `previous_schema_id` | text | yes | the version active before; null for the first activation |
| `activated_at` | instant | no | |
| `activated_by` | text | no | email; `system` for the start-up import |
| `seq` | integer, identity | no | insertion order (ties of `activated_at`) |

Index `app_schema_activations_app_idx` on `(app_id)`. Listed newest first (`activated_at` desc, `seq` desc).

### `app_content_versions`

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | text (uuid) | no | primary key |
| `content_id` | text | no | the content |
| `app_id` | text | no | the content's app (activation and readiness queries by app) |
| `schema_id` | text | no | the pinned schema version |
| `schema_version` | text | no | its `x-schema-version` (denormalised for the mirror and the header) |
| `data` | json | no | the authoring document |
| `resolved` | json | yes | the resolved document; null when it has no references, or (adopted) when they could not be resolved |
| `has_references` | boolean | no | the document holds at least one reference (tells "no references" from "not resolved") |
| `source` | text | no | `editor` \| `re-resolve` \| `adopted` |
| `based_on_version_id` | text | yes | the content version the editor started from (prepare), or the one re-resolved |
| `created_at` | instant | no | |
| `created_by` | text | no | email (adopted: the stored `updated_by`) |
| `seq` | integer, identity | no | insertion order: "newest" = highest `seq` |

Index `app_content_versions_content_schema_idx` on `(content_id, schema_id, seq)` (live version per schema version);
index `app_content_versions_app_schema_idx` on `(app_id, schema_id)` (readiness, activation, version counts). Rows are
never updated; they are deleted only with their content (or swept when their content is gone).

### `app_content_references`

| Column | Type | Null | Notes |
|---|---|---|---|
| `content_version_id` | text | no | a **live** content version |
| `content_id` | text | no | its content (guards count distinct contents) |
| `schema_id` | text | no | its schema version (usages show it) |
| `path` | text | no | JSON Pointer of the reference in the authoring document (`/Levels/0/Puzzles/2/prompt/PromptText`) |
| `ref_type` | text | no | `grapheme` \| `word` \| `sound` |
| `target_id` | text | no | grapheme, word or sound id |
| `fingerprint` | text | no | SHA-256 hex of the canonical projection with an empty base (research R12) |

Constraints: primary key `(content_version_id, path)`; index `app_content_references_target_idx` on
`(ref_type, target_id)` (delete guards and usages); index `app_content_references_content_idx` on
`(content_id, schema_id)` (replaced when a newer version supersedes the live one).

Only live versions have rows: inserting a content version for `(content, schema)` deletes the rows of the version it
supersedes and inserts its own, in the same transaction (A15). Superseded versions keep their `data` and `resolved`
only.

## Down file `drizzle/down/0014_schema_builder.sql` (016 format)

```sql
-- Down of 0014_schema_builder: schema versions and activations, content versions and references, the active pointer
-- and the mirror sync time. The previous release does not need them: apps.schema and app_contents.data stay current
-- (spec 017, research R15). On a database where the release has started, app_schema_versions holds the legacy import:
-- --allow-data-loss needed.
-- guard: column app_contents.synced_at
-- guard: column apps.active_schema_id
-- guard: table app_content_references
-- guard: table app_content_versions
-- guard: table app_schema_activations
-- guard: table app_schema_versions
ALTER TABLE "app_contents" DROP COLUMN "synced_at";
--> statement-breakpoint
ALTER TABLE "apps" DROP COLUMN "active_schema_id";
--> statement-breakpoint
DROP TABLE "app_content_references";
--> statement-breakpoint
DROP TABLE "app_content_versions";
--> statement-breakpoint
DROP TABLE "app_schema_activations";
--> statement-breakpoint
DROP TABLE "app_schema_versions";
```

The exact statements follow the generated up in reverse order (the generated file decides the order; the down mirrors
it). Dropping each table drops its constraints, indexes and identity sequence. No `CASCADE`; reversible (no
`-- irreversible:`).

## Records and patches (`apps.repository.ts`)

- `AppSchemaVersionRecord = typeof appSchemaVersionsTable.$inferSelect`.
- `AppSchemaActivationRecord = Omit<typeof appSchemaActivationsTable.$inferSelect, 'seq'>`.
- `AppContentVersionRecord = Omit<typeof appContentVersionsTable.$inferSelect, 'seq'>`;
  `AppContentVersionSummaryRecord` = without `data` and `resolved`.
- `AppContentReferenceRecord = typeof appContentReferencesTable.$inferSelect`.
- `AppRecord` gains `activeSchemaId: string | null`; `AppContentRecord` gains `syncedAt: Date | null`.
- `AppContentSummaryRecord` = content without `data` (as today).

## Repository additions (`AppsRepository`; mock and Postgres pass the same contract scenarios)

| Method | Outcome |
|---|---|
| `listSchemaVersions(appId)` | versions newest first, each with `contentCount` (contents with a live version for it) and `missingContentCount` |
| `findSchemaVersion(appId, revision)` / `findSchemaVersionById(id)` | the version or `undefined` |
| `insertSchemaVersion(row without revision, baseRevision: number \| null, options?: { legacyFetchedAt?, activateIfFirst: by })` | atomic: app exists (`not-found`), latest revision = base (`conflict` + latest revision), version string free (`version-taken` + its revision), greater than the latest version's when there is one (`version-not-greater` + the latest string); assigns `revision`. When it is the app's first version: also sets `apps.active_schema_id`, `schema`, `schema_version`, `updated_at` and inserts the activation (`previous_schema_id` null). Never changes the active version otherwise |
| `insertApp(row, first?)` (T024) | with `first`, the app and its first version (as `insertSchemaVersion` with no base: revision 1, activated) in one transaction; a refused version stores neither (`taken`) |
| `readiness(appId, schemaId)` | the blocking contents (`missing-version` \| `previous-release-edit`), by name, language, id |
| `activateSchemaVersion(appId, schemaId, by, at)` | atomic, app row locked `FOR UPDATE`: `not-found`; `already-active` (nothing written); `blocked` + the blocking list (re-checked in the transaction); else sets the active pointer and `apps.schema`/`schema_version`/`updated_at`, rewrites every content's mirror (`data`, `schema_version`) from its live version for the target with `synced_at` = its `updated_at`, inserts the activation; returns it |
| `listActivations(appId)` | newest first |
| `insertContent(row, version?, references)` | as today plus, when `version` is given (a versioned app), the first content version and its reference rows; the mirror and `synced_at = updated_at` set from it — atomically |
| `insertContentVersion(contentId, version, references, contentPatch)` | atomic: content exists (`not-found`); inserts the version; replaces the reference rows of `(content, schema)`; applies `contentPatch` (`updated_at`, `updated_by`, `lang_code`, the mirror when the version becomes the mirror's source per FR-017) and sets `synced_at = updated_at`; `no-language` / `taken` as `updateContent` |
| `updateContent(id, patch)` | as today (rename only); also sets `synced_at = updated_at` |
| `deleteContent(id)` | also deletes its versions and reference rows |
| `deleteApp(id)` | also deletes its versions and activations (still refused while it has contents) |
| `listContentVersions(contentId)` / `findContentVersion(contentId, versionId)` | newest first / one; each with `live` |
| `liveContentVersions(contentIds)` | per content, its live versions (one per schema id), without `data`/`resolved` unless asked |
| `listReferences(contentVersionIds)` | the reference rows of these (live) versions, by version then path |
| `countReferences(targets: { type, id }[])` | distinct **existing** contents with a live version referencing any target |
| `findUsages(targets)` | one item per live content version: `{ appId, appName, contentId, contentName, langCode, contentVersionId, schemaId, schemaRevision, schemaVersion, active, references: [{ path, type, id }] }`, by app name, content name, language, revision |
| `unsyncedContents(appId?)` | contents whose `synced_at` is null or ≠ `updated_at` (unversioned or edited by the previous release), with their stored `data`, `schema_version`, `updated_by` |
| `sweepOrphans()` | deletes content versions and reference rows whose content no longer exists, and versions/activations of apps that no longer exist; returns the counts |

## State rules

- **Active version**: `apps.active_schema_id`; null means legacy (FR-016). **Latest version**: highest `revision`.
- **`apps.schema`** = the active version's `compiled` without `x-cms-ref` (the mirror, T022), except for an app that is `needs-import` because the previous
  release wrote an unimportable schema there: it keeps that schema until the next activation (spec FR-017).
- **Live content version** of `(content, schema)`: its row with the highest `seq`. **Served**: the live one for the
  active version.
- **Mirror source** (FR-017): the served version, else the content's newest live version (highest `seq` among live
  ones), else unchanged (unversioned). Every write of this release sets the mirror from it and `synced_at = updated_at`;
  activation rewrites it for every content of the app.
- **Previous-release edit**: `synced_at` is not null and ≠ `updated_at`. **Unversioned**: no content version.
- **Schema outdated**: content version — `schema_id` ≠ the app's `active_schema_id`; content — no live version for the
  active version.
- **References outdated** (live content version): `has_references` and `resolved` null (`snapshot-stale`), or any
  reference row's target is `missing`, in another language than the content (`wrong-language`), or has a different
  fingerprint (`changed`); for the served version also `snapshot-stale` on every reference while the content has a
  previous-release edit.
- **Public document** (contract §6.6): served version → `resolved` when not null; else its `data` when
  `has_references` is false; else 409 `CONTENT_NOT_RESOLVED`. Versions but none served → 409 `CONTENT_VERSION_MISSING`.
  Unversioned → the stored `data` when it holds no value at a `reference` node of the active version, else 409
  `CONTENT_NOT_RESOLVED`.
- **Activation blocked** for target T: some content of the app has no live version for T, or has a previous-release
  edit.
