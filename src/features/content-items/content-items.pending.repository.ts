import type { pendingPackDeletionsTable } from './content-items.schema';

/** A deleted version whose public files are not all deleted yet (the table row). */
export type PendingPackDeletionRecord = typeof pendingPackDeletionsTable.$inferSelect;

/** Order shared by every implementation: oldest deletion first, then item id. */
export const byDeletedAtThenId = (a: PendingPackDeletionRecord, b: PendingPackDeletionRecord): number =>
  a.deletedAt.getTime() - b.deletedAt.getTime() || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0);

/**
 * Pending pack deletions (spec 035 research R4). Implementations: `content-items.pending.repository.mock.ts` and
 * `content-items.pending.repository.postgres.ts`; both pass `__tests__/content-items.pending.repository.feature`.
 */
export interface PendingPackDeletionsRepository {
  /** Records a deletion; an id already recorded keeps its first record. */
  add: (row: PendingPackDeletionRecord) => Promise<void>;
  /** Every pending deletion, oldest first. */
  findAll: () => Promise<PendingPackDeletionRecord[]>;
  /** Forgets these ids; how many were pending. */
  remove: (itemIds: readonly string[]) => Promise<number>;
}
