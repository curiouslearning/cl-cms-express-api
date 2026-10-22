import type {
  appContentReferencesTable,
  appContentsTable,
  appContentVersionsTable,
  appSchemaActivationsTable,
  appSchemaVersionsTable,
  appsTable,
} from './apps.schema';

/** Stored rows (constitution II); internal insertion-order columns (`seq`) are left out. */
export type AppRecord = typeof appsTable.$inferSelect;
export type AppContentRecord = typeof appContentsTable.$inferSelect;
/** A content without its document, for lists. */
export type AppContentSummaryRecord = Omit<AppContentRecord, 'data'>;
export type AppSchemaVersionRecord = typeof appSchemaVersionsTable.$inferSelect;
export type AppSchemaActivationRecord = Omit<typeof appSchemaActivationsTable.$inferSelect, 'seq'>;
export type AppContentVersionRecord = Omit<typeof appContentVersionsTable.$inferSelect, 'seq'>;
/** A content version without its documents, for lists. */
export type AppContentVersionSummaryRecord = Omit<AppContentVersionRecord, 'data' | 'resolved'>;
export type AppContentReferenceRecord = typeof appContentReferencesTable.$inferSelect;

/** The whole seed (or any seed) of the apps tables. */
export interface AppsSeed {
  apps: AppRecord[];
  contents: AppContentRecord[];
}

export type AppPatch = Partial<
  Pick<AppRecord, 'name' | 'url' | 'schema' | 'schemaVersion' | 'schemaFetchedAt' | 'activeSchemaId' | 'updatedAt'>
>;
export type AppContentPatch = Partial<
  Pick<AppContentRecord, 'name' | 'langCode' | 'schemaVersion' | 'data' | 'updatedAt' | 'updatedBy' | 'syncedAt'>
>;

/**
 * Write outcomes: `taken` = a unique key (app name; app + language + content name) is in use; `not-found` = the row
 * itself does not exist; `in-use` = an app delete refused because contents refer to it; `no-app` / `no-language` = a
 * content refers to an app or language that does not exist (checked atomically with the write).
 */
export type Taken = 'taken';
export type NotFound = 'not-found';
export type InUse = 'in-use';
export type NoApp = 'no-app';
export type NoLanguage = 'no-language';

const byId = (a: { id: string }, b: { id: string }): number => a.id.localeCompare(b.id);

/** List orders shared by every implementation (locale-aware, then id). */
export const byAppName = (a: AppRecord, b: AppRecord): number => a.name.localeCompare(b.name) || byId(a, b);
export const byContentName = (a: AppContentSummaryRecord, b: AppContentSummaryRecord): number =>
  a.name.localeCompare(b.name) || a.langCode.localeCompare(b.langCode) || byId(a, b);

/** Drops the document (lists never carry it). */
export const summaryOf = ({ data: _data, ...summary }: AppContentRecord): AppContentSummaryRecord => summary;

/**
 * Data-access port for apps and their contents. Implementations: `apps.repository.mock.ts` and
 * `apps.repository.postgres.ts`; both pass `__tests__/apps.repository.feature`. Outcomes are returned, never thrown.
 */
export interface AppsRepository {
  /** By name. */
  listApps: () => Promise<AppRecord[]>;
  /** Number of contents per app id (apps without contents are absent). */
  contentCounts: () => Promise<Map<string, number>>;
  findApp: (id: string) => Promise<AppRecord | undefined>;
  insertApp: (row: AppRecord) => Promise<AppRecord | Taken>;
  /** An empty patch returns the app unchanged. */
  updateApp: (id: string, patch: AppPatch) => Promise<AppRecord | NotFound | Taken>;
  /** Refused while the app has contents. */
  deleteApp: (id: string) => Promise<AppRecord | NotFound | InUse>;

  /** An app's contents without their documents, by name, then language, then id; optionally one language only. */
  listContents: (appId: string, langCode?: string) => Promise<AppContentSummaryRecord[]>;
  findContent: (id: string) => Promise<AppContentRecord | undefined>;
  /** Checks, atomically with the insert: the app exists, the language exists, the name is free. */
  insertContent: (row: AppContentRecord) => Promise<AppContentRecord | NoApp | NoLanguage | Taken>;
  /** A changed `langCode` must name an existing language. An empty patch returns the content unchanged. */
  updateContent: (id: string, patch: AppContentPatch) => Promise<AppContentRecord | NotFound | NoLanguage | Taken>;
  deleteContent: (id: string) => Promise<AppContentRecord | NotFound>;

  /** Contents in a language (the language delete guard). */
  countByLanguage: (langCode: string) => Promise<number>;
}
