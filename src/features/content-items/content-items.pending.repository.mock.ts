import { byDeletedAtThenId, type PendingPackDeletionRecord, type PendingPackDeletionsRepository } from './content-items.pending.repository';

/** In-memory pending pack deletions over a private copy of the seed (none by default). */
export function createMockPendingPackDeletionsRepository(seed: PendingPackDeletionRecord[] = []): PendingPackDeletionsRepository {
  const rows = new Map<string, PendingPackDeletionRecord>();
  for (const row of seed) if (!rows.has(row.itemId)) rows.set(row.itemId, structuredClone(row));

  return {
    add: (row) => {
      if (!rows.has(row.itemId)) rows.set(row.itemId, structuredClone(row));
      return Promise.resolve();
    },

    findAll: () => Promise.resolve([...rows.values()].map((row) => structuredClone(row)).sort(byDeletedAtThenId)),

    remove: (itemIds) => Promise.resolve([...new Set(itemIds)].filter((id) => rows.delete(id)).length),
  };
}
