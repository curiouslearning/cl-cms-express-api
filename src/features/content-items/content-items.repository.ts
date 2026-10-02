import type { ContentKind, ContentStatus } from './content-items.types';

export interface ContentItemRecord {
  id: string;
  kind: ContentKind;
  engineSlug: string;
  /** "" unless kind is core, or lang under a three-tier engine. */
  bookSlug: string;
  /** "" unless kind is lang. */
  langCode: string;
  version: number;
  status: ContentStatus;
  filename: string;
  size: number;
  /** Object-store key of the uploaded ZIP. */
  storageKey: string;
  /** Object-store key of the PNG icon (language packs only). */
  iconStorageKey: string | null;
  versionNotes: string;
  uploadedBy: string | null;
  promotedBy: string | null;
  promotedAt: Date | null;
  demotedBy: string | null;
  demotedAt: Date | null;
  /** Historical: set on every promotion and never cleared, for the publish change report. */
  lastPromotedBy: string | null;
  lastPromotedAt: Date | null;
  createdAt: Date;
}

export type ContentItemPatch = Partial<
  Pick<
    ContentItemRecord,
    | 'status'
    | 'versionNotes'
    | 'promotedBy'
    | 'promotedAt'
    | 'demotedBy'
    | 'demotedAt'
    | 'lastPromotedBy'
    | 'lastPromotedAt'
  >
>;

export interface ContentItemFilter {
  kind?: ContentKind | undefined;
  status?: ContentStatus | undefined;
  engineSlug?: string | undefined;
  langCode?: string | undefined;
}

/** Data-access port for uploaded content items. */
export interface ContentItemsRepository {
  /** Newest first. */
  findAll: (filter?: ContentItemFilter) => Promise<ContentItemRecord[]>;
  findById: (id: string) => Promise<ContentItemRecord | undefined>;
  update: (id: string, patch: ContentItemPatch) => Promise<ContentItemRecord | undefined>;
  deleteByIds: (ids: string[]) => Promise<number>;
  insert: (row: ContentItemRecord) => Promise<ContentItemRecord>;
  /** The next version of a logical item (highest existing + 1, or 1); allocated atomically. */
  nextVersion: (key: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode'>) => Promise<number>;
}

/** Identity used for versioning and promotion: one production row per logical item. */
export const logicalKey = (item: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode'>): string =>
  `${item.kind}|${item.engineSlug}|${item.bookSlug}|${item.langCode}`;
