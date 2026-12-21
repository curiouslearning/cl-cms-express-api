export const CONTENT_KINDS = ['engine', 'core', 'lang'] as const;
/** `engine` = shared runtime, `core` = optional mid tier (e.g. a book), `lang` = per-language pack. */
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const CHANNELS = ['development', 'production'] as const;
export type Channel = (typeof CHANNELS)[number];
export type ContentStatus = Channel;

/** One uploaded ZIP version, enriched with display titles for the CMS inventory. */
export interface ContentItem {
  id: string;
  kind: ContentKind;
  engineSlug: string;
  engineTitle: string;
  engineHasCoreLevel: boolean;
  bookSlug: string | null;
  bookTitle: string | null;
  langCode: string | null;
  languageDisplayName: string | null;
  version: number;
  versionNotes: string;
  status: ContentStatus;
  size: number;
  filename: string;
  hasIcon: boolean;
  uploadedBy: string | null;
  promotedBy: string | null;
  promotedAt: string | null;
  createdAt: string;
  /** #121: the manifests that pin this version; absent when none does (list and get only). */
  pinnedBy?: PinningManifest[];
}

export interface PromotionResult {
  item: ContentItem;
  /** The version that was in production before, now back in development. */
  replaced: ContentItem | null;
}

export interface DemotionResult {
  dryRun: boolean;
  item: ContentItem;
  /** Dependent production items demoted with it (engine → core/lang, core → lang). */
  cascaded: ContentItem[];
}

/**
 * POC (CLT-129): what became of an engine or book ZIP's asset-requirements.json, as the requirements feature reports it:
 * none in the ZIP; saved as a version waiting for an admin; unchanged (it equals the version named); invalid, or an
 * error while saving it (why).
 */
export type RequirementsNotice =
  | { outcome: 'none' }
  | { outcome: 'saved' | 'unchanged'; revision: number }
  | { outcome: 'invalid' | 'error'; message: string };

/**
 * Git Issue #119: what became of an engine ZIP's content-schema.json, as the apps feature reports it: none in the ZIP;
 * kept as the linked app's proposal (an admin saves it); unchanged (it equals the app's latest version, named); no app is
 * linked to the engine; invalid, or an error while keeping it (why). Nothing is ever saved as a schema version.
 */
export type SchemaNotice =
  | { outcome: 'none' }
  | { outcome: 'proposed'; appId: string }
  | { outcome: 'unchanged'; appId: string; revision: number }
  | { outcome: 'unlinked' }
  | { outcome: 'invalid' | 'error'; message: string };

/** Answer to an upload. `deduped` = an earlier upload with the same Idempotency-Key was replayed. */
export interface UploadResult {
  item: ContentItem;
  /** Manifest the language tile was added to, or null. */
  autoAddedTo: string | null;
  deduped: boolean;
  /** POC (CLT-129): an engine or book ZIP's requirements file; null for a language pack or a replay. */
  requirements: RequirementsNotice | null;
  /** Git Issue #119: an engine ZIP's schema file; null for a book or language pack or a replay. */
  schema: SchemaNotice | null;
}

export interface SupersededReport {
  scanned: number;
  freedBytes: number;
  items: ContentItem[];
}

/** The pack versions the live and the recent revisions use, by item id (spec 035; from the revisions feature). */
export interface PackReferences {
  liveRevision: number | null;
  live: ReadonlySet<string>;
  /** The last 10 revisions, plus the live one. */
  recent: ReadonlySet<string>;
  /** A publish is running: it may list any version that still had a row when it read the CMS (spec 035 T010). */
  publishRunning: boolean;
}

/** A manifest that pins a version (#121; from the game-manifests feature). */
export interface PinningManifest {
  id: string;
  name: string;
  langCode: string;
}

/** What deleting one version did (spec 035). */
export interface DeleteVersionResult {
  /** The deleted version, as it was. */
  item: ContentItem;
  /** True when a recent revision uses it, so its public files stay (a pending pack deletion). */
  publicFilesKept: boolean;
  /** True when the live revision uses it (only possible with `force`): publish again. */
  usedByLiveRevision: boolean;
}
