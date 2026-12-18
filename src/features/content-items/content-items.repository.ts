import type { contentItemsTable } from './content-items.schema';
import type { ContentKind, ContentStatus } from './content-items.types';

/** A stored content item: the table row (constitution II), without the Postgres insertion order. */
export type ContentItemRecord = Omit<typeof contentItemsTable.$inferSelect, 'seq'>;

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
    // Set by the pack backfill (spec 034) on items uploaded before spec 028.
    | 'packBytes'
    | 'packFileCount'
    | 'iconBytes'
    | 'iconSha256'
  >
>;

export interface ContentItemFilter {
  kind?: ContentKind | undefined;
  status?: ContentStatus | undefined;
  engineSlug?: string | undefined;
  langCode?: string | undefined;
}

/** List order shared by every implementation: newest first; ties keep insertion order. */
export const newestFirst = (a: ContentItemRecord, b: ContentItemRecord): number =>
  b.createdAt.getTime() - a.createdAt.getTime();

/**
 * Data-access port for uploaded content items. Implementations: `content-items.repository.mock.ts` and
 * `content-items.repository.postgres.ts`; both pass `__tests__/content-items.repository.feature`.
 */
export interface ContentItemsRepository {
  /** Newest first. */
  findAll: (filter?: ContentItemFilter) => Promise<ContentItemRecord[]>;
  findById: (id: string) => Promise<ContentItemRecord | undefined>;
  /** An empty patch returns the item unchanged; undefined when the id is unknown. */
  update: (id: string, patch: ContentItemPatch) => Promise<ContentItemRecord | undefined>;
  /** How many of the given (distinct) ids existed and were deleted. */
  deleteByIds: (ids: string[]) => Promise<number>;
  /**
   * #121 review: deletes those of the given (distinct, existing) ids that no manifest pins, with the pin check and the
   * delete in one step (one transaction on Postgres, no await between them on the mock), so a pin stored before it
   * cannot be missed. Answers the ids deleted and the ids kept because a manifest pins them, in the order given.
   */
  deleteUnpinned: (ids: string[]) => Promise<{ deleted: string[]; pinned: string[] }>;
  /** Stores the item; an existing item with the same id is replaced and keeps its place. */
  insert: (row: ContentItemRecord) => Promise<ContentItemRecord>;
  /** The next version of a logical item (highest existing + 1, or 1); allocated atomically. */
  nextVersion: (key: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode'>) => Promise<number>;
}

/** Identity used for versioning and promotion: one production row per logical item. */
export const logicalKey = (item: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode'>): string =>
  `${item.kind}|${item.engineSlug}|${item.bookSlug}|${item.langCode}`;
