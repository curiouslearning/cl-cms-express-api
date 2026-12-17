import { and, eq, getTableColumns, inArray, sql, type SQL } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { insertMissing, single } from '@/shared/db/rows';
import { contentItemsFixtures } from './content-items.fixtures';
import {
  newestFirst,
  type ContentItemFilter,
  type ContentItemRecord,
  type ContentItemsRepository,
} from './content-items.repository';
import { contentItemsTable, contentItemVersionsTable } from './content-items.schema';

const { seq: _seq, ...columns } = getTableColumns(contentItemsTable);

const filterBy = (filter: ContentItemFilter): SQL | undefined =>
  and(
    filter.kind === undefined ? undefined : eq(contentItemsTable.kind, filter.kind),
    filter.status === undefined ? undefined : eq(contentItemsTable.status, filter.status),
    filter.engineSlug === undefined ? undefined : eq(contentItemsTable.engineSlug, filter.engineSlug),
    filter.langCode === undefined ? undefined : eq(contentItemsTable.langCode, filter.langCode),
  );

/**
 * Locks these content items FOR KEY SHARE inside `tx`, in id order, and answers those that exist (#121 review): a
 * manifest write takes it for the versions it newly pins, so it and a version's delete (which locks the row FOR
 * UPDATE before reading the pins) wait for each other. Uploads' updates (FOR NO KEY UPDATE) do not wait for it.
 */
export async function lockContentItemsIn(tx: DbTx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx
    .select({ id: contentItemsTable.id })
    .from(contentItemsTable)
    .where(inArray(contentItemsTable.id, [...ids]))
    .orderBy(contentItemsTable.id)
    .for('key share');
  return new Set(rows.map((row) => row.id));
}

export interface PostgresContentItemsOptions {
  /** Which of these ids a manifest pins, read inside the delete's transaction (#121 review; wired in repositories.ts). */
  pinnedIn?: (tx: DbTx, ids: readonly string[]) => Promise<ReadonlySet<string>>;
}

/** Postgres implementation of ContentItemsRepository; behaves like the mock (content-items.repository.feature). */
export function createPostgresContentItemsRepository(
  db: Database,
  { pinnedIn = () => Promise.resolve(new Set<string>()) }: PostgresContentItemsOptions = {},
): ContentItemsRepository {
  const findById = async (id: string) =>
    (await db.select(columns).from(contentItemsTable).where(eq(contentItemsTable.id, id)))[0];

  return {
    findAll: async (filter = {}) =>
      (
        await db.select(columns).from(contentItemsTable).where(filterBy(filter)).orderBy(contentItemsTable.seq)
      ).sort(newestFirst),

    findById,

    update: async (id, patch) =>
      Object.keys(patch).length === 0
        ? findById(id)
        : (await db.update(contentItemsTable).set(patch).where(eq(contentItemsTable.id, id)).returning(columns))[0],

    deleteByIds: async (ids) => {
      const distinct = [...new Set(ids)];
      if (distinct.length === 0) return 0;
      const deleted = await db
        .delete(contentItemsTable)
        .where(inArray(contentItemsTable.id, distinct))
        .returning({ id: contentItemsTable.id });
      return deleted.length;
    },

    // The rows are locked first, then the pins are read and the unpinned rows deleted, all in one transaction.
    deleteUnpinned: async (ids) => {
      const distinct = [...new Set(ids)];
      if (distinct.length === 0) return { deleted: [], pinned: [] };
      return db.transaction(async (tx) => {
        const locked = await tx
          .select({ id: contentItemsTable.id })
          .from(contentItemsTable)
          .where(inArray(contentItemsTable.id, distinct))
          .orderBy(contentItemsTable.id)
          .for('update');
        const existing = new Set(locked.map((row) => row.id));
        const present = distinct.filter((id) => existing.has(id));
        const pins = await pinnedIn(tx, present);
        const deleted = present.filter((id) => !pins.has(id));
        if (deleted.length > 0) await tx.delete(contentItemsTable).where(inArray(contentItemsTable.id, deleted));
        return { deleted, pinned: present.filter((id) => pins.has(id)) };
      });
    },

    // Like the mock's Map.set: an item with the same id is replaced and keeps its place.
    insert: async (row) => {
      const { id: _id, ...changes } = row;
      const rows = await db
        .insert(contentItemsTable)
        .values(row)
        .onConflictDoUpdate({ target: contentItemsTable.id, set: changes })
        .returning(columns);
      return single(rows, 'content item');
    },

    // One statement: the counter row is locked while it moves to max(handed out, highest stored) + 1, so concurrent
    // uploads of one item get consecutive versions.
    nextVersion: async ({ kind, engineSlug, bookSlug, langCode }) => {
      const highestStored = sql`(select coalesce(max(${contentItemsTable.version}), 0) from ${contentItemsTable} where ${and(
        eq(contentItemsTable.kind, kind),
        eq(contentItemsTable.engineSlug, engineSlug),
        eq(contentItemsTable.bookSlug, bookSlug),
        eq(contentItemsTable.langCode, langCode),
      )})`;
      const rows = await db
        .insert(contentItemVersionsTable)
        .values({ kind, engineSlug, bookSlug, langCode, lastVersion: sql`${highestStored} + 1` })
        .onConflictDoUpdate({
          target: [
            contentItemVersionsTable.kind,
            contentItemVersionsTable.engineSlug,
            contentItemVersionsTable.bookSlug,
            contentItemVersionsTable.langCode,
          ],
          set: { lastVersion: sql`greatest(${contentItemVersionsTable.lastVersion}, ${highestStored}) + 1` },
        })
        .returning({ lastVersion: contentItemVersionsTable.lastVersion });
      return single(rows, 'version counter').lastVersion;
    },
  };
}

/** Loads the content item fixtures; existing rows are left as they are. Version counters start empty, as in the mock. */
export async function seedContentItems(
  db: Database,
  seed: ContentItemRecord[] = contentItemsFixtures(),
): Promise<void> {
  await insertMissing(db, contentItemsTable, seed);
}
