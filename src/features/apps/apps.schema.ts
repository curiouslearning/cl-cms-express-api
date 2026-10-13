import { index, json, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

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
    /** When the schema was last fetched from the app (contract v2 §4); null when it was uploaded. */
    schemaFetchedAt: instant('schema_fetched_at'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [unique('apps_name_unique').on(table.name)],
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
  },
  (table) => [
    // Also serves "an app's contents" (app_id is its first column).
    unique('app_contents_app_lang_name_unique').on(table.appId, table.langCode, table.name),
    // The language delete guard counts a language's contents.
    index('app_contents_lang_code_idx').on(table.langCode),
  ],
);
