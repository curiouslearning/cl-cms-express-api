import { sql } from 'drizzle-orm';
import { boolean, index, integer, json, pgTable, primaryKey, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { Definition, Problem } from './apps.definition';
import type { VersionSuggestion } from './apps.versioning';

// No foreign keys (spec 008): `app_contents.app_id` and `lang_code` are checked by the repository, atomically with the
// write (spec 010, research R7). Documents are `json`, so they come back with their keys in the order they were sent.

/** Apps (games) and the JSON Schema of the content document each one expects. */
export const appsTable = pgTable(
  'apps',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    url: text('url').notNull(),
    schema: json('schema').$type<Record<string, unknown>>().notNull(),
    /** `schema["x-schema-version"]`. */
    schemaVersion: text('schema_version').notNull(),
    /** When the schema was last fetched from the app (contract v2 §4); null when it was uploaded. Deprecated (spec 017). */
    schemaFetchedAt: instant('schema_fetched_at'),
    /** The active schema version (spec 017, D10); null = legacy (not imported yet). */
    activeSchemaId: text('active_schema_id'),
    /** The engine whose gameplay data schema this app holds (spec 040); null = not linked. An engine has at most one app. */
    engineSlug: text('engine_slug'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [unique('apps_name_unique').on(table.name), unique('apps_engine_slug_unique').on(table.engineSlug)],
);

/** One content document of an app, in one language, validated against the app's schema. */
export const appContentsTable = pgTable(
  'app_contents',
  {
    id: text('id').primaryKey(),
    appId: text('app_id').notNull(),
    name: text('name').notNull(),
    langCode: text('lang_code').notNull(),
    /** The app's schemaVersion when the document was last validated. */
    schemaVersion: text('schema_version').notNull(),
    data: json('data').$type<Record<string, unknown>>().notNull(),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    /**
     * The `updated_at` this release wrote together with the mirror (`data`, `schema_version`) (spec 017, R21); null =
     * never written by this release. A different `updated_at` means the previous release wrote the row.
     */
    syncedAt: instant('synced_at'),
  },
  (table) => [
    // Also serves "an app's contents" (app_id is its first column).
    unique('app_contents_app_lang_name_unique').on(table.appId, table.langCode, table.name),
    // The language delete guard counts a language's contents.
    index('app_contents_lang_code_idx').on(table.langCode),
  ],
);

// Spec 017 (schema builder). `apps.schema`/`schema_version` hold the active version's compiled authoring schema and
// `app_contents.data`/`schema_version` mirror the served content version, so the previous release keeps working.

/** Immutable, numbered schema versions of an app (spec 017, FR-001). */
export const appSchemaVersionsTable = pgTable(
  'app_schema_versions',
  {
    id: text('id').primaryKey(),
    appId: text('app_id').notNull(),
    /** 1, 2, … per app; the latest version is the highest. */
    revision: integer('revision').notNull(),
    /** The definition's `schemaVersion` (`x-schema-version`). */
    schemaVersion: text('schema_version').notNull(),
    /** The definition (contract §2). */
    definition: json('definition').$type<Definition>().notNull(),
    /** The authoring schema (contract §5.1). */
    compiled: json('compiled').$type<Record<string, unknown>>().notNull(),
    /** The public schema (contract §5.2). */
    publicSchema: json('public_schema').$type<Record<string, unknown>>().notNull(),
    /** The warnings at save time (contract §7). */
    warnings: json('warnings').$type<Problem[]>().notNull(),
    /** The version suggestion at save time (contract §3.4). */
    versionSuggestion: json('version_suggestion').$type<VersionSuggestion>().notNull(),
    /** `builder` | `import-upload` | `import-app-url` | `legacy`. */
    source: text('source').notNull(),
    /** The fetched URL for `import-app-url`, else null. */
    sourceUrl: text('source_url'),
    createdAt: instant('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    unique('app_schema_versions_app_revision_unique').on(table.appId, table.revision),
    // Also serves "an app's versions" (app_id is its first column).
    unique('app_schema_versions_app_version_unique').on(table.appId, table.schemaVersion),
  ],
);

/** Insert-only log of schema version activations (D10). */
export const appSchemaActivationsTable = pgTable(
  'app_schema_activations',
  {
    id: text('id').primaryKey(),
    appId: text('app_id').notNull(),
    schemaId: text('schema_id').notNull(),
    revision: integer('revision').notNull(),
    /** The version active before; null for the app's first activation. */
    previousSchemaId: text('previous_schema_id'),
    activatedAt: instant('activated_at').notNull(),
    /** Email; `system` for the start-up import. */
    activatedBy: text('activated_by').notNull(),
    /** Insertion order (ties of `activated_at`). */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [index('app_schema_activations_app_idx').on(table.appId)],
);

/** Immutable content versions (D11): the newest per (content, schema version) is live. */
export const appContentVersionsTable = pgTable(
  'app_content_versions',
  {
    id: text('id').primaryKey(),
    contentId: text('content_id').notNull(),
    appId: text('app_id').notNull(),
    /** The pinned schema version. */
    schemaId: text('schema_id').notNull(),
    /** Its `x-schema-version` (for the mirror and the public header). */
    schemaVersion: text('schema_version').notNull(),
    /** The authoring document. */
    data: json('data').$type<Record<string, unknown>>().notNull(),
    /** The resolved document; null without references, or (adopted) when they could not be resolved. */
    resolved: json('resolved').$type<Record<string, unknown>>(),
    /** The document holds at least one reference. */
    hasReferences: boolean('has_references').notNull(),
    /** `editor` | `re-resolve` | `adopted` | `accepted` (from a draft, Git Issue #120). */
    source: text('source').notNull(),
    /** The version the editor started from (prepare), or the one re-resolved. */
    basedOnVersionId: text('based_on_version_id'),
    createdAt: instant('created_at').notNull(),
    createdBy: text('created_by').notNull(),
    /** Insertion order: the newest is the highest. */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [
    index('app_content_versions_content_schema_idx').on(table.contentId, table.schemaId, table.seq),
    index('app_content_versions_app_schema_idx').on(table.appId, table.schemaId),
  ],
);

/**
 * A draft's status (Git Issue #120): `pending` until a signed-in editor accepts or discards it; `superseded` when a
 * newer pending draft of the same content and schema version replaced it.
 */
export type DraftStatus = 'pending' | 'accepted' | 'discarded' | 'superseded';

/**
 * Drafts of gameplay documents (Git Issue #120): a document written with a bearer token (an MCP tool, or REST with a
 * token) waits here until a signed-in editor accepts it (a live version is stored in `app_content_versions` from it)
 * or discards it. Their own table, so that no reader of the versions (the previous image's included) can see a draft:
 * a draft is never live, never served, never the mirror and has no reference rows.
 */
export const appContentDraftsTable = pgTable(
  'app_content_drafts',
  {
    id: text('id').primaryKey(),
    /** The document's id; for a proposed document (`name` set) the id it gets when its first draft is accepted. */
    contentId: text('content_id').notNull(),
    appId: text('app_id').notNull(),
    /** The schema version the draft was checked against. */
    schemaId: text('schema_id').notNull(),
    /** Its `x-schema-version`. */
    schemaVersion: text('schema_version').notNull(),
    /** The authoring document, checked like any save. */
    data: json('data').$type<Record<string, unknown>>().notNull(),
    /** The document holds at least one reference (resolved again on accept). */
    hasReferences: boolean('has_references').notNull(),
    /** `editor` | `re-resolve`: the write that made it. */
    source: text('source').notNull(),
    /** The version (or draft) the writer started from; null for a new document. */
    basedOnVersionId: text('based_on_version_id'),
    /** A proposed document's name and language (a token's create, no `app_contents` row yet); null otherwise. */
    name: text('name'),
    langCode: text('lang_code'),
    status: text('status').$type<DraftStatus>().notNull(),
    createdAt: instant('created_at').notNull(),
    /** Email of the token's owner. */
    createdBy: text('created_by').notNull(),
    /** Email of the editor who accepted or discarded it, and when; null otherwise. */
    reviewedBy: text('reviewed_by'),
    reviewedAt: instant('reviewed_at'),
    /** Insertion order: the newest is the highest. */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [
    // At most one pending draft per document and schema version; a newer one supersedes it in the same write.
    uniqueIndex('app_content_drafts_one_pending').on(table.contentId, table.schemaId).where(sql`${table.status} = 'pending'`),
    index('app_content_drafts_content_idx').on(table.contentId, table.seq),
    // An app's proposed documents.
    index('app_content_drafts_app_idx').on(table.appId),
  ],
);

/** One row per reference of a live content version (delete guards, usages, staleness). */
export const appContentReferencesTable = pgTable(
  'app_content_references',
  {
    contentVersionId: text('content_version_id').notNull(),
    contentId: text('content_id').notNull(),
    schemaId: text('schema_id').notNull(),
    /** JSON Pointer of the reference in the authoring document. */
    path: text('path').notNull(),
    /** `grapheme` | `word` | `sound` | `syllable` | `sentence` (`REFERENCE_KINDS`). */
    refType: text('ref_type').notNull(),
    targetId: text('target_id').notNull(),
    /** SHA-256 hex of the canonical projection with an empty base (research R12). */
    fingerprint: text('fingerprint').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.contentVersionId, table.path] }),
    index('app_content_references_target_idx').on(table.refType, table.targetId),
    index('app_content_references_content_idx').on(table.contentId, table.schemaId),
  ],
);

/**
 * The schema the newest engine upload of an app's engine carried, converted, waiting for an admin to save it as a version
 * (Git Issue #119). One per app; a newer upload's replaces it. No upload writes a schema version.
 */
export const appSchemaProposalsTable = pgTable('app_schema_proposals', {
  appId: text('app_id').primaryKey(),
  /** The engine upload (content item) that carried it. */
  contentItemId: text('content_item_id').notNull(),
  /** The engine the app was linked to when it was stored. */
  engineSlug: text('engine_slug').notNull(),
  definition: json('definition').$type<Definition>().notNull(),
  /** The import's warnings. */
  warnings: json('warnings').$type<Problem[]>().notNull(),
  /** The uploader's email. */
  uploadedBy: text('uploaded_by').notNull(),
  createdAt: instant('created_at').notNull(),
});
