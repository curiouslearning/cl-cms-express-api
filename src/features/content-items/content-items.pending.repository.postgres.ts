import { inArray } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { byDeletedAtThenId, type PendingPackDeletionsRepository } from './content-items.pending.repository';
import { pendingPackDeletionsTable as pending } from './content-items.schema';

/** Postgres implementation of PendingPackDeletionsRepository; behaves like the mock. */
export function createPostgresPendingPackDeletionsRepository(db: Database): PendingPackDeletionsRepository {
  return {
    add: async (row) => {
      await db.insert(pending).values(row).onConflictDoNothing({ target: pending.itemId });
    },

    findAll: async () => (await db.select().from(pending)).sort(byDeletedAtThenId),

    remove: async (itemIds) => {
      if (itemIds.length === 0) return 0;
      const deleted = await db
        .delete(pending)
        .where(inArray(pending.itemId, [...new Set(itemIds)]))
        .returning({ itemId: pending.itemId });
      return deleted.length;
    },
  };
}
