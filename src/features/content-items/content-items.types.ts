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

/** Answer to an upload. `deduped` = an earlier upload with the same Idempotency-Key was replayed. */
export interface UploadResult {
  item: ContentItem;
  /** Manifest the language tile was added to, or null. */
  autoAddedTo: string | null;
  deduped: boolean;
}

export interface SupersededReport {
  scanned: number;
  freedBytes: number;
  items: ContentItem[];
}
