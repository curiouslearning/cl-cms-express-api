import { contentItemsFixtures } from './content-items.fixtures';
import { logicalKey, type ContentItemRecord, type ContentItemsRepository } from './content-items.repository';

/** In-memory content-items repository over a private copy of the seed. */
export function createMockContentItemsRepository(
  seed: ContentItemRecord[] = contentItemsFixtures(),
): ContentItemsRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.id, row]));
  const allocated = new Map<string, number>();

  return {
    findAll: (filter = {}) =>
      Promise.resolve(
        structuredClone(
          [...rows.values()].filter(
            (row) =>
              (filter.kind === undefined || row.kind === filter.kind) &&
              (filter.status === undefined || row.status === filter.status) &&
              (filter.engineSlug === undefined || row.engineSlug === filter.engineSlug) &&
              (filter.langCode === undefined || row.langCode === filter.langCode),
          ),
        ).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      ),

    findById: (id) => Promise.resolve(structuredClone(rows.get(id))),

    update: (id, patch) => {
      const row = rows.get(id);
      if (row) Object.assign(row, patch);
      return Promise.resolve(structuredClone(row));
    },

    deleteByIds: (ids) => Promise.resolve(ids.filter((id) => rows.delete(id)).length),

    insert: (row) => {
      rows.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    // Remembers what it handed out, so concurrent uploads of one tile get consecutive versions.
    nextVersion: (key) => {
      const wanted = logicalKey(key);
      let highest = allocated.get(wanted) ?? 0;
      for (const row of rows.values()) if (logicalKey(row) === wanted) highest = Math.max(highest, row.version);
      allocated.set(wanted, highest + 1);
      return Promise.resolve(highest + 1);
    },
  };
}
