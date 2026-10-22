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
  schemaVersions: AppSchemaVersionRecord[];
  activations: AppSchemaActivationRecord[];
}

/** A schema version in a list: without its documents, with what the list shows (contract §8.1). */
export interface SchemaVersionSummaryRecord
  extends Omit<AppSchemaVersionRecord, 'definition' | 'compiled' | 'publicSchema' | 'warnings' | 'versionSuggestion'> {
  /** It is the app's active version. */
  active: boolean;
  /** It has the app's highest revision. */
  latest: boolean;
  /** Contents with a live content version for it. */
  contentCount: number;
  /** The app's other contents (what blocks activating it). */
  missingContentCount: number;
}

/** An app's active revision (null when none is active) and its latest revision. */
export interface SchemaHeads {
  activeRevision: number | null;
  latestRevision: number;
}

/** A schema version to insert: the repository assigns its revision. */
export type NewSchemaVersion = Omit<AppSchemaVersionRecord, 'revision'>;

export interface InsertSchemaVersionOptions {
  /** The id of the activation recorded when this is the app's first version. */
  activationId: string;
  /** Deprecated fetch paths: `apps.schema_fetched_at` when the first version is activated (default null). */
  schemaFetchedAt?: Date | null;
}

/**
 * What inserting a schema version did (contract §3.4 "Rules on save", checked atomically): `conflict` = the latest
 * revision is not the base; `version-taken` = another version of the app has the string; `version-not-greater` = the
 * string is not greater than the latest version's.
 */
export type SchemaVersionWrite =
  | { outcome: 'inserted'; version: AppSchemaVersionRecord; activated: boolean }
  | { outcome: 'not-found' }
  | { outcome: 'conflict'; latestRevision: number | null }
  | { outcome: 'version-taken'; revision: number }
  | { outcome: 'version-not-greater'; latestSchemaVersion: string };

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

/** Newest first: highest revision first. */
export const byRevisionDesc = (a: { revision: number }, b: { revision: number }): number => b.revision - a.revision;

/** Drops the documents of a schema version. */
export const versionSummaryOf = ({
  definition: _d,
  compiled: _c,
  publicSchema: _p,
  warnings: _w,
  versionSuggestion: _s,
  ...summary
}: AppSchemaVersionRecord): Omit<SchemaVersionSummaryRecord, 'active' | 'latest' | 'contentCount' | 'missingContentCount'> => summary;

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
  /** Refused while the app has contents; also deletes its schema versions and activations. */
  deleteApp: (id: string) => Promise<AppRecord | NotFound | InUse>;

  // Schema versions (spec 017) ------------------------------------------------------------------------------------

  /** An app's versions, newest first, with their counts; [] for an unknown app. */
  listSchemaVersions: (appId: string) => Promise<SchemaVersionSummaryRecord[]>;
  findSchemaVersion: (appId: string, revision: number) => Promise<AppSchemaVersionRecord | undefined>;
  findSchemaVersionById: (id: string) => Promise<AppSchemaVersionRecord | undefined>;
  /**
   * Inserts a version with the next revision, atomically checking the app, the base revision and the version string.
   * The app's first version is also activated: `apps.active_schema_id`, `schema`, `schema_version` and `updated_at`
   * (its `createdAt`) are set and an activation is recorded by its `createdBy`. Any later version changes nothing else.
   */
  insertSchemaVersion: (
    row: NewSchemaVersion,
    baseRevision: number | null,
    options: InsertSchemaVersionOptions,
  ) => Promise<SchemaVersionWrite>;
  /** An app's activations, newest first. */
  listActivations: (appId: string) => Promise<AppSchemaActivationRecord[]>;
  /** Per app with a version: the active and the latest revision (app lists). */
  listSchemaHeads: () => Promise<Map<string, SchemaHeads>>;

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
