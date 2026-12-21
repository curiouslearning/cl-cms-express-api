import { compareText } from '@/shared/data/collation';
import type {
  appContentDraftsTable,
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
/** A content version without its documents, for lists; `hasSnapshot` = it has a resolved document. */
export type AppContentVersionSummaryRecord = Omit<AppContentVersionRecord, 'data' | 'resolved'> & { hasSnapshot: boolean };
export type AppContentReferenceRecord = typeof appContentReferencesTable.$inferSelect;
/** A draft of a gameplay document (Git Issue #120), in its own table. */
export type AppContentDraftRecord = Omit<typeof appContentDraftsTable.$inferSelect, 'seq'>;
/** A draft without its document, for lists. */
export type AppContentDraftSummaryRecord = Omit<AppContentDraftRecord, 'data'>;
/** A draft to store: the repository sets its status (`pending`) and review. */
export type NewContentDraft = Omit<AppContentDraftRecord, 'status' | 'reviewedBy' | 'reviewedAt'>;

/** The whole seed (or any seed) of the apps tables. */
export interface AppsSeed {
  apps: AppRecord[];
  contents: AppContentRecord[];
  schemaVersions: AppSchemaVersionRecord[];
  activations: AppSchemaActivationRecord[];
  contentVersions: AppContentVersionRecord[];
  references: AppContentReferenceRecord[];
}

/** A reference of a content version, as the service records it (the repository adds the version, content and schema). */
export type NewReference = Pick<AppContentReferenceRecord, 'path' | 'refType' | 'targetId' | 'fingerprint'>;

/**
 * A content write is refused because a referenced phonics item is gone (spec 019 R6a): the repository locks the
 * referenced rows in the write's transaction and finds them missing. The service reports each as REFERENCE_NOT_FOUND.
 */
export interface ReferencesGone {
  referencesGone: { path: string; refType: string; targetId: string }[];
}

/** The first content version of a new content, with its references. */
export interface FirstContentVersion {
  version: AppContentVersionRecord;
  references: NewReference[];
}

/** What a new content version changes on its content (besides the mirror and the sync time). */
export type ContentVersionPatch = Required<Pick<AppContentRecord, 'updatedAt' | 'updatedBy'>> &
  Partial<Pick<AppContentRecord, 'langCode' | 'name'>>;

/** A content version in a list, without its documents. */
export interface ContentVersionListItem extends AppContentVersionSummaryRecord {
  /** The newest of its content for its schema version. */
  live: boolean;
}

/** One content version with its documents. */
export interface ContentVersionItem extends AppContentVersionRecord {
  live: boolean;
}

/** A live reference target and the app whose content holds it. */
export interface TargetAppRecord {
  refType: string;
  targetId: string;
  appId: string;
  appName: string;
}

export interface ReferenceTargetRecord {
  type: string;
  id: string;
}

/** One live content version that references some of the targets (contract §8.5 `Usage`). */
export interface UsageRecord {
  appId: string;
  appName: string;
  contentId: string;
  contentName: string;
  langCode: string;
  contentVersionId: string;
  schemaId: string;
  schemaRevision: number;
  schemaVersion: string;
  /** Its schema version is the app's active one. */
  active: boolean;
  /** By path. */
  references: { path: string; type: string; id: string }[];
}

/** A content that blocks activating a schema version (contract §8.1a `BlockingContent`). */
export interface BlockingContentRecord {
  contentId: string;
  name: string;
  langCode: string;
  /** `missing-version` (no live version for the target; unversioned included) wins over `previous-release-edit`. */
  reason: 'missing-version' | 'previous-release-edit';
}

export interface ActivationOptions {
  activationId: string;
  /** Email of the admin (or `system`). */
  by: string;
  at: Date;
  /**
   * `apps.schema_fetched_at`, written with the schema (Git Issue #73): the target's save time when it was fetched from
   * the app's URL (`import-app-url`), else null.
   */
  schemaFetchedAt: Date | null;
}

/**
 * What activating a schema version did: `not-found` = no such app, or the version is not one of its versions;
 * `already-active` and `blocked` write nothing.
 */
export type ActivationWrite =
  | { outcome: 'activated'; activation: AppSchemaActivationRecord }
  | { outcome: 'already-active' }
  | { outcome: 'blocked'; blocking: BlockingContentRecord[] }
  | { outcome: 'not-found' };

/** What a start-up sweep removed. */
export interface SweepCounts {
  contentVersions: number;
  references: number;
  schemaVersions: number;
  activations: number;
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

/** An app's first schema version, inserted with the app. */
export interface FirstSchemaVersion extends InsertSchemaVersionOptions {
  version: NewSchemaVersion;
}

export interface InsertSchemaVersionOptions {
  /** The id of the activation recorded when this is the app's first version. */
  activationId: string;
  /**
   * `apps.schema_fetched_at` when this is the app's first version, activated with it (default null): the version's
   * save time when it was fetched from the app's URL, or a legacy app's own for the start-up sync (Git Issue #73).
   */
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

/** A schema version write that wrote nothing because the rules on save refused it (Git Issue #71). */
export type RefusedSchemaVersionWrite = Exclude<SchemaVersionWrite, { outcome: 'inserted' } | { outcome: 'not-found' }>;

/** A schema version to save with an app's change (Git Issue #71): what `insertSchemaVersion` takes. */
export interface SchemaVersionToSave {
  row: NewSchemaVersion;
  baseRevision: number | null;
  options: InsertSchemaVersionOptions;
}

export type AppPatch = Partial<
  Pick<AppRecord, 'name' | 'url' | 'schema' | 'schemaVersion' | 'schemaFetchedAt' | 'activeSchemaId' | 'engineSlug' | 'updatedAt'>
>;
export type AppContentPatch = Partial<
  Pick<AppContentRecord, 'name' | 'langCode' | 'schemaVersion' | 'data' | 'updatedAt' | 'updatedBy' | 'syncedAt'>
>;

/**
 * Write outcomes: `taken` = a unique key (app name; app + language + content name) is in use; `not-found` = the row
 * itself does not exist; `in-use` = an app delete refused because contents refer to it; `no-app` / `no-language` = a
 * content refers to an app or language that does not exist (checked atomically with the write); `engine-taken` = another
 * app is linked to the engine (spec 040; a taken name or id wins over it).
 */
export type Taken = 'taken';
export type EngineTaken = 'engine-taken';
export type NotFound = 'not-found';
export type InUse = 'in-use';
export type NoApp = 'no-app';
export type NoLanguage = 'no-language';
/** A draft accept or discard found the version, but it is not a pending draft (Git Issue #120). */
export type NotPending = 'not-pending';
/** A delete that keeps live contents found a live version (Git Issue #120). */
export type HasLive = 'live';
/** A proposed document's drafts were deleted (Git Issue #120). */
export type Deleted = 'deleted';

/** Who accepted or discarded a draft, and when (Git Issue #120). */
export interface DraftReview {
  by: string;
  at: Date;
}

const byId = (a: { id: string }, b: { id: string }): number => compareText(a.id, b.id);

/** List orders shared by every implementation: the root collation, never the host's locale (spec 068), then id. */
export const byAppName = (a: AppRecord, b: AppRecord): number => compareText(a.name, b.name) || byId(a, b);
export const byContentName = (a: Pick<AppContentSummaryRecord, 'name' | 'langCode' | 'id'>, b: Pick<AppContentSummaryRecord, 'name' | 'langCode' | 'id'>): number =>
  compareText(a.name, b.name) || compareText(a.langCode, b.langCode) || byId(a, b);

/** Usages: by app name, content name, language, then schema revision. */
export const byUsage = (a: UsageRecord, b: UsageRecord): number =>
  compareText(a.appName, b.appName) ||
  compareText(a.contentName, b.contentName) ||
  compareText(a.langCode, b.langCode) ||
  a.schemaRevision - b.schemaRevision ||
  compareText(a.contentVersionId, b.contentVersionId);

/** Blocking contents: by name, language, then id (as content lists). */
export const byBlocking = (a: BlockingContentRecord, b: BlockingContentRecord): number =>
  compareText(a.name, b.name) || compareText(a.langCode, b.langCode) || compareText(a.contentId, b.contentId);

/**
 * The blocking contents of an app for a target schema version (contract §8.1a): those without a live version for it,
 * and those the previous release edited since this release last wrote them.
 */
export function blockingContentsOf(
  contents: readonly Pick<AppContentRecord, 'id' | 'name' | 'langCode' | 'updatedAt' | 'syncedAt'>[],
  withVersion: ReadonlySet<string>,
): BlockingContentRecord[] {
  return contents
    .flatMap((c): BlockingContentRecord[] => {
      if (!withVersion.has(c.id)) return [{ contentId: c.id, name: c.name, langCode: c.langCode, reason: 'missing-version' }];
      if (c.syncedAt !== null && c.syncedAt.getTime() !== c.updatedAt.getTime()) {
        return [{ contentId: c.id, name: c.name, langCode: c.langCode, reason: 'previous-release-edit' }];
      }
      return [];
    })
    .sort(byBlocking);
}

/** A plain code-unit order (the same in both implementations, unlike a collation). */
export const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Drops the documents of a content version. */
export const contentVersionSummaryOf = ({ data: _d, resolved, ...summary }: AppContentVersionRecord): AppContentVersionSummaryRecord => ({
  ...summary,
  hasSnapshot: resolved !== null,
});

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
  /**
   * With `first`, the app and its first schema version (revision 1, activated as `insertSchemaVersion` does) are
   * stored atomically: a refused version (its id taken) stores neither, so a new app never lacks its first version.
   */
  insertApp: (row: AppRecord, first?: FirstSchemaVersion) => Promise<AppRecord | Taken | EngineTaken>;
  /** An empty patch returns the app unchanged. */
  updateApp: (id: string, patch: AppPatch) => Promise<AppRecord | NotFound | Taken | EngineTaken>;
  /**
   * The app's change and, with `version`, a schema version saved first by the rules of `insertSchemaVersion`, written
   * together or not at all (Git Issue #71): a refused version writes nothing and is answered as it is; a refused change
   * (the app gone, its name or engine taken) stores no version either.
   */
  updateAppWithVersion: (
    id: string,
    patch: AppPatch,
    version?: SchemaVersionToSave,
  ) => Promise<AppRecord | NotFound | Taken | EngineTaken | RefusedSchemaVersionWrite>;
  /** The app linked to an engine (spec 040), if any. */
  findAppByEngine: (engineSlug: string) => Promise<AppRecord | undefined>;
  /** Refused while the app has contents; also deletes its schema versions and activations. */
  deleteApp: (id: string) => Promise<AppRecord | NotFound | InUse>;

  // Schema versions (spec 017) ------------------------------------------------------------------------------------

  /** An app's versions, newest first, with their counts; [] for an unknown app. */
  listSchemaVersions: (appId: string) => Promise<SchemaVersionSummaryRecord[]>;
  findSchemaVersion: (appId: string, revision: number) => Promise<AppSchemaVersionRecord | undefined>;
  findSchemaVersionById: (id: string) => Promise<AppSchemaVersionRecord | undefined>;
  /**
   * Inserts a version with the next revision, atomically checking the app, the base revision and the version string.
   * The app's first version is also activated: `apps.active_schema_id`, `schema`, `schema_version`,
   * `schema_fetched_at` (the options' `schemaFetchedAt`) and `updated_at` (its `createdAt`) are set and an activation
   * is recorded by its `createdBy`. Any later version changes nothing else.
   */
  insertSchemaVersion: (
    row: NewSchemaVersion,
    baseRevision: number | null,
    options: InsertSchemaVersionOptions,
  ) => Promise<SchemaVersionWrite>;
  /** An app's activations, newest first. */
  listActivations: (appId: string) => Promise<AppSchemaActivationRecord[]>;
  /** The contents that block activating the schema version (contract §8.1a), by name, language, id. */
  readiness: (appId: string, schemaId: string) => Promise<BlockingContentRecord[]>;
  /**
   * Activates a schema version atomically (the app row locked, blocking re-checked): the active pointer, `apps.schema`
   * / `schemaVersion` / `updatedAt` from the target, `schemaFetchedAt` from the options, every content's mirror
   * (`data`, `schemaVersion`) from its live version for the target with `syncedAt = updatedAt` (`updatedAt`
   * unchanged), and an activation row. No content version is inserted or changed.
   */
  activateSchemaVersion: (appId: string, schemaId: string, options: ActivationOptions) => Promise<ActivationWrite>;
  /** Per app with a version: the active and the latest revision (app lists). */
  listSchemaHeads: () => Promise<Map<string, SchemaHeads>>;

  /** An app's contents without their documents, by name, then language, then id; optionally one language only. */
  listContents: (appId: string, langCode?: string) => Promise<AppContentSummaryRecord[]>;
  findContent: (id: string) => Promise<AppContentRecord | undefined>;
  /**
   * Checks, atomically with the insert: the app exists, the language exists, the name is free. With `first` (a
   * versioned app), also stores the content's first content version and its references, the mirror (`data`,
   * `schemaVersion`) from that version. `syncedAt` is set to `updatedAt` (this release wrote the row).
   */
  insertContent: (row: AppContentRecord, first?: FirstContentVersion) => Promise<AppContentRecord | NoApp | NoLanguage | Taken | ReferencesGone>;
  /**
   * A changed `langCode` must name an existing language. An empty patch returns the content unchanged; any other
   * patch also sets `syncedAt` to the resulting `updatedAt`, unless it sets `syncedAt` itself.
   */
  updateContent: (id: string, patch: AppContentPatch) => Promise<AppContentRecord | NotFound | NoLanguage | Taken>;
  /**
   * Also deletes its content versions, references and drafts. With `keepLive`, a content with a live version is kept and the
   * outcome is `live` (Git Issue #120: a token deletes only a content whose versions are all drafts).
   */
  deleteContent: (id: string, options?: { keepLive?: boolean }) => Promise<AppContentRecord | NotFound | HasLive>;

  // Content versions (spec 017) -----------------------------------------------------------------------------------

  /**
   * Inserts a content version, atomically: the content exists; it becomes the live version of its (content, schema
   * version), whose reference rows it replaces (other schema versions' rows stay); the patch is applied (a changed
   * language must exist, a changed name must be free) and `syncedAt` set to its `updatedAt`; the mirror (`data`,
   * `schemaVersion`) follows the version when it is now the served one (its schema version is active) or when the
   * content has no served version (then the newest live one is the mirror's source).
   */
  insertContentVersion: (
    contentId: string,
    version: AppContentVersionRecord,
    references: NewReference[],
    patch: ContentVersionPatch,
  ) => Promise<AppContentRecord | NotFound | NoLanguage | Taken | ReferencesGone>;

  // Drafts (Git Issue #120): their own table; no read of the versions above ever sees one ---------------------------

  /**
   * Stores a pending draft, atomically: an earlier pending draft of the same (content, schema version) becomes
   * `superseded`. Neither a content row, its mirror, its versions nor any reference row changes. A draft of a content
   * (`name` null): the content exists (`not-found`). A draft of a proposed document (`name` and `langCode` set, a
   * token's create): no content has its id, the app and the language exist, and no content and no other proposed
   * document with a pending draft has that name in that language (`taken`).
   */
  insertDraft: (draft: NewContentDraft) => Promise<AppContentDraftRecord | NotFound | NoApp | NoLanguage | Taken>;
  /** A draft of the content, any status, with its document. */
  findDraft: (contentId: string, draftId: string) => Promise<AppContentDraftRecord | undefined>;
  /** Per content, its drafts of every status, newest first, without documents; contents without drafts are absent. */
  listDrafts: (contentIds: readonly string[]) => Promise<Map<string, AppContentDraftSummaryRecord[]>>;
  /** An app's proposed documents (no content row): their pending drafts, newest first; optionally one language only. */
  listProposals: (appId: string, langCode?: string) => Promise<AppContentDraftSummaryRecord[]>;
  /** Deletes the drafts of a proposed document; `not-found` when it has none or has a content row. */
  deleteProposal: (contentId: string) => Promise<Deleted | NotFound>;
  /**
   * Accepts a pending draft: in one write, the draft must be pending (`not-pending` otherwise; one of the content's,
   * `not-found` otherwise), `version` is stored as `insertContentVersion` stores one, and the draft becomes `accepted`
   * with the review. A refused write changes nothing. For a proposed document `newContent` is its content row, inserted
   * with the version as its first (`insertContent`'s rules).
   */
  acceptDraft: (
    contentId: string,
    draftId: string,
    version: AppContentVersionRecord,
    references: NewReference[],
    patch: ContentVersionPatch,
    review: DraftReview,
    newContent?: AppContentRecord,
  ) => Promise<AppContentRecord | NotFound | NotPending | NoApp | NoLanguage | Taken | ReferencesGone>;
  /** A pending draft becomes `discarded` with the review. */
  discardDraft: (contentId: string, draftId: string, review: DraftReview) => Promise<AppContentDraftRecord | NotFound | NotPending>;

  // Content versions, read (spec 017) -------------------------------------------------------------------------------

  /** Every version of a content, newest first. */
  listContentVersions: (contentId: string) => Promise<ContentVersionListItem[]>;
  findContentVersion: (contentId: string, versionId: string) => Promise<ContentVersionItem | undefined>;
  /** Per content, its live versions (one per schema version), newest first; contents without versions are absent. */
  liveContentVersions: (contentIds: readonly string[]) => Promise<Map<string, AppContentVersionSummaryRecord[]>>;
  /** A content's live version for one schema version, with its documents. */
  liveContentVersion: (contentId: string, schemaId: string) => Promise<AppContentVersionRecord | undefined>;
  /** The reference rows of these (live) versions, by version (in the order given), then path. */
  listReferences: (contentVersionIds: readonly string[]) => Promise<AppContentReferenceRecord[]>;
  /** Distinct existing contents with a live version referencing any of the targets (every schema version). */
  countReferences: (targets: readonly ReferenceTargetRecord[]) => Promise<number>;
  /** Distinct (reference kind, target id, app) of every live reference, in one query (spec 019: the library's "used by"). */
  targetApps: () => Promise<TargetAppRecord[]>;
  /** Whether an app exists (spec 019: an unknown app in a library filter is a 400). */
  appExists: (id: string) => Promise<boolean>;
  /** One usage per live content version referencing any of the targets, by app, content, language, revision. */
  findUsages: (targets: readonly ReferenceTargetRecord[]) => Promise<UsageRecord[]>;
  /** Contents this release did not write last (`syncedAt` null or not `updatedAt`), optionally of one app, by id. */
  unsyncedContents: (appId?: string) => Promise<AppContentRecord[]>;
  /** Deletes content versions and references of deleted contents, and versions and activations of deleted apps. */
  sweepOrphans: () => Promise<SweepCounts>;

  /** Contents in a language (the language delete guard). */
  countByLanguage: (langCode: string) => Promise<number>;
}
