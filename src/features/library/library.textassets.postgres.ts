import { count, eq, inArray } from 'drizzle-orm';
import type { AssetType, AssetRegistryWriter, DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { inChunks, isUniqueViolation } from '@/shared/db/rows';
import { asTransaction, BatchError } from '@/shared/data/unit-of-work';
import type { RegistryFacts } from './library.facts';
import { byTextThenId, type NoLanguage, type NotFound, type Referenced, type Taken, type TextAssetRepository } from './library.repository';
import { sentencesTable, syllablesTable, type uiTextsTable } from './library.schema';

/** The row shape every text asset shares (syllable, sentence, UI text). */
interface TextRow {
  id: string;
  languageCode: string;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface PostgresTextAssetsDeps {
  db: Database;
  /** The registry writer, called inside the transaction of every write. */
  registry: AssetRegistryWriter<DbTx>;
  /** Locks the language row FOR SHARE in the insert's transaction and says whether it exists. */
  lockLanguage: (tx: DbTx, code: string) => Promise<boolean>;
  /** Counts the live content references to the targets, inside the delete's transaction. */
  countReferences: (tx: DbTx, targets: readonly { type: string; id: string }[]) => Promise<number>;
}

/**
 * One Postgres text asset repository (syllables, sentences, UI text), mirroring `createMockTextAssets`: every write and
 * its registry row commit in one transaction; a delete locks its row `FOR UPDATE` before counting references.
 * `table` is `syllablesTable`, `sentencesTable` or `uiTextsTable` (typed as the syllable table: the columns used here
 * are shared). What is unique per language is the table's unique constraint; `order` is the list order (default: text).
 */
export function createPostgresTextAssets<R extends TextRow>(
  table: typeof syllablesTable | typeof sentencesTable | typeof uiTextsTable,
  type: AssetType,
  facts: (row: R) => RegistryFacts,
  { db, registry, lockLanguage, countReferences }: PostgresTextAssetsDeps,
  { order = byTextThenId }: { order?: (a: R, b: R) => number } = {},
): TextAssetRepository<R> {
  const t = table as typeof syllablesTable;
  const find = async (id: string): Promise<R | undefined> => (await db.select().from(t).where(eq(t.id, id)))[0] as unknown as R | undefined;

  return {
    list: async (languageCode) => ((await db.select().from(t).where(eq(t.languageCode, languageCode))) as unknown as R[]).sort(order),
    find,
    findExisting: async (ids) => {
      const found = new Set<string>();
      for (const part of inChunks(ids)) for (const { id } of await db.select({ id: t.id }).from(t).where(inArray(t.id, part))) found.add(id);
      return found;
    },
    insert: (row) =>
      db.transaction(async (tx): Promise<R | Taken | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return 'no-language';
        const [inserted] = (await tx.insert(t).values(row as typeof t.$inferInsert).onConflictDoNothing().returning()) as unknown as R[];
        if (!inserted) return 'taken';
        await registry.register(tx, { id: inserted.id, languageCode: inserted.languageCode, type, ...facts(inserted), at: inserted.createdAt });
        return inserted;
      }),
    update: async (id, patch) => {
      if (Object.keys(patch).length === 0) return (await find(id)) ?? 'not-found';
      try {
        return await db.transaction(async (tx): Promise<R | NotFound> => {
          const [updated] = (await tx.update(t).set(patch as Partial<typeof t.$inferInsert>).where(eq(t.id, id)).returning()) as unknown as R[];
          if (!updated) return 'not-found';
          await registry.touch(tx, id, { ...facts(updated), at: (patch as { updatedAt?: Date }).updatedAt ?? new Date() });
          return updated;
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) return 'taken';
        throw error;
      }
    },
    delete: (id) =>
      db.transaction(async (tx): Promise<R | NotFound | Referenced> => {
        const [row] = (await tx.select().from(t).where(eq(t.id, id)).for('update')) as unknown as R[];
        if (!row) return 'not-found';
        const referenced = await countReferences(tx, [{ type, id }]);
        if (referenced > 0) return { referenced };
        await tx.delete(t).where(eq(t.id, id));
        await registry.retire(tx, id, new Date());
        return row;
      }),
    count: async (languageCode) => (await db.select({ n: count() }).from(t).where(eq(t.languageCode, languageCode)))[0]?.n ?? 0,
    insertMany: async (batch, handle) => {
      const tx = asTransaction(handle);
      // The language rows are locked FOR SHARE first (code order), then the rows are written one by one so a clash names its item.
      const first = new Map<string, number>();
      batch.forEach((row, index) => first.has(row.languageCode) || first.set(row.languageCode, index));
      for (const code of [...first.keys()].sort()) {
        if (!(await lockLanguage(tx, code))) throw new BatchError(first.get(code) ?? 0, 'no-language');
      }
      const stored: R[] = [];
      for (const [index, row] of batch.entries()) {
        const [inserted] = (await tx.insert(t).values(row as typeof t.$inferInsert).onConflictDoNothing().returning()) as unknown as R[];
        if (!inserted) throw new BatchError(index, 'taken');
        stored.push(inserted);
      }
      return stored;
    },
    updateMany: async (updates, handle) => {
      const tx = asTransaction(handle);
      // Rows are locked first, in id order, so two batches never wait on each other in a cycle.
      const ids = [...new Set(updates.map((u) => u.id))].sort();
      const locked = ids.length === 0 ? [] : ((await tx.select().from(t).where(inArray(t.id, ids)).orderBy(t.id).for('update')) as unknown as R[]);
      const current = new Map(locked.map((row) => [row.id, row]));
      const stored: R[] = [];
      for (const [index, { id, patch }] of updates.entries()) {
        const row = current.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        if (Object.keys(patch).length === 0) {
          stored.push(row);
          continue;
        }
        try {
          const [updated] = (await tx.update(t).set(patch as Partial<typeof t.$inferInsert>).where(eq(t.id, id)).returning()) as unknown as R[];
          if (!updated) throw new BatchError(index, 'not-found');
          current.set(id, updated);
          stored.push(updated);
        } catch (error: unknown) {
          if (isUniqueViolation(error)) throw new BatchError(index, 'taken');
          throw error;
        }
      }
      return stored;
    },
    lockMany: async (ids, handle) => {
      const wanted = [...new Set(ids)].sort();
      if (wanted.length > 0) await asTransaction(handle).select({ id: t.id }).from(t).where(inArray(t.id, wanted)).orderBy(t.id).for('update');
    },
    findMany: async (ids, handle) => {
      const wanted = [...new Set(ids)];
      return wanted.length === 0 ? [] : ((await asTransaction(handle).select().from(t).where(inArray(t.id, wanted))) as unknown as R[]);
    },
  };
}

/**
 * Locks the referenced syllable and sentence rows `FOR SHARE` (ids sorted, syllables then sentences) inside the
 * caller's transaction and returns the keys (`type:id`) of those that exist; other kinds are ignored (Git Issue #114).
 * The apps repository calls it, next to phonics' lock, before storing a content version's references, so a delete
 * (which locks its row `FOR UPDATE`) and the save cannot both succeed (spec 019 R6a).
 */
export async function lockLibraryReferenceTargets(tx: DbTx, targets: readonly { type: string; id: string }[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (const [type, table] of [['syllable', syllablesTable], ['sentence', sentencesTable]] as const) {
    const ids = [...new Set(targets.filter((t) => t.type === type).map((t) => t.id))].sort();
    if (ids.length === 0) continue;
    for (const row of await tx.select({ id: table.id }).from(table).where(inArray(table.id, ids)).orderBy(table.id).for('share')) found.add(`${type}:${row.id}`);
  }
  return found;
}
