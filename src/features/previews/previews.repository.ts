import type { previewsTable } from './previews.schema';

export interface PreviewZip {
  /** "core", "book-<slug>" or "lang-<code>". */
  name: string;
  itemId: string;
  version: number;
  size: number;
  storageKey: string;
}

/** A preview capability: the table row (constitution II). */
export type PreviewRecord = typeof previewsTable.$inferSelect;

/**
 * Data-access port for preview capabilities. Implementations: `previews.repository.mock.ts` and
 * `previews.repository.postgres.ts`; both pass `__tests__/previews.repository.feature`.
 */
export interface PreviewsRepository {
  /**
   * Stores the preview; an existing preview with the same token is replaced. Every preview that ended by its `createdAt`
   * is removed first, so the table does not grow without bound.
   */
  insert: (row: PreviewRecord) => Promise<PreviewRecord>;
  /** Undefined when unknown or expired at `now`; an expired preview is removed. */
  findByToken: (token: string, now: Date) => Promise<PreviewRecord | undefined>;
}
