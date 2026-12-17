import { and, eq, inArray } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { isUniqueViolation } from '@/shared/db/rows';
import {
  byListOrder,
  byManifestThenPosition,
  type GameManifestEntryRecord,
  type GameManifestRecord,
  type GameManifestsRepository,
  type StoredGameManifest,
} from './game-manifests.repository';
import { gameManifestEntriesTable, gameManifestsTable } from './game-manifests.schema';

type Queries = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;

const withoutSeq = ({ seq: _seq, ...manifest }: typeof gameManifestsTable.$inferSelect): GameManifestRecord => manifest;

const entriesOf = async (db: Pick<Database, 'select'>, manifestIds: readonly string[]): Promise<GameManifestEntryRecord[]> =>
  manifestIds.length === 0
    ? []
    : (await db.select().from(gameManifestEntriesTable).where(inArray(gameManifestEntriesTable.manifestId, [...manifestIds]))).sort(
        byManifestThenPosition,
      );

const insertEntries = async (tx: Queries, entries: readonly GameManifestEntryRecord[]): Promise<void> => {
  if (entries.length > 0) await tx.insert(gameManifestEntriesTable).values([...entries]);
};

/** Deletes a language's manifests and their games inside the caller's transaction (the language delete). */
export async function deleteGameManifestsOfLanguage(tx: DbTx | Queries, langCode: string): Promise<number> {
  const deleted = await tx
    .delete(gameManifestsTable)
    .where(eq(gameManifestsTable.langCode, langCode))
    .returning({ id: gameManifestsTable.id });
  if (deleted.length > 0) {
    await tx.delete(gameManifestEntriesTable).where(
      inArray(
        gameManifestEntriesTable.manifestId,
        deleted.map(({ id }) => id),
      ),
    );
  }
  return deleted.length;
}

/** Postgres implementation of GameManifestsRepository; behaves like the mock (game-manifests.repository.feature). */
export function createPostgresGameManifestsRepository(db: Database): GameManifestsRepository {
  /** The manifest locked FOR UPDATE inside `tx`, with its games. */
  const locked = async (tx: DbTx, id: string): Promise<StoredGameManifest | undefined> => {
    const [row] = await tx.select().from(gameManifestsTable).where(eq(gameManifestsTable.id, id)).for('update');
    return row && { manifest: withoutSeq(row), entries: await entriesOf(tx, [id]) };
  };

  return {
    findAll: async (filter = {}) => {
      const conditions = [
        ...(filter.langCode === undefined ? [] : [eq(gameManifestsTable.langCode, filter.langCode)]),
        ...(filter.purpose === undefined ? [] : [eq(gameManifestsTable.purpose, filter.purpose)]),
      ];
      const rows = await db.select().from(gameManifestsTable).where(and(...conditions));
      return rows.sort(byListOrder).map(withoutSeq);
    },

    findById: async (id) => {
      const [row] = await db.select().from(gameManifestsTable).where(eq(gameManifestsTable.id, id));
      return row && withoutSeq(row);
    },

    findLanguageManifest: async (langCode) => {
      const [row] = await db
        .select()
        .from(gameManifestsTable)
        .where(and(eq(gameManifestsTable.langCode, langCode), eq(gameManifestsTable.purpose, 'language')));
      return row && withoutSeq(row);
    },

    findEntries: (manifestIds) => entriesOf(db, manifestIds),

    insert: async (next) => {
      const [taken] = await db.select({ id: gameManifestsTable.id }).from(gameManifestsTable).where(eq(gameManifestsTable.id, next.manifest.id));
      if (taken) return 'id-taken';
      try {
        await db.transaction(async (tx) => {
          await tx.insert(gameManifestsTable).values(next.manifest);
          await insertEntries(tx, next.entries);
        });
      } catch (error: unknown) {
        if (!isUniqueViolation(error)) throw error;
        // The id was taken in between, or the language already has its language manifest (the partial unique index).
        const [row] = await db.select({ id: gameManifestsTable.id }).from(gameManifestsTable).where(eq(gameManifestsTable.id, next.manifest.id));
        return row ? 'id-taken' : 'language-taken';
      }
      return { manifest: { ...next.manifest }, entries: next.entries.map((entry) => ({ ...entry })) };
    },

    write: (id, apply) =>
      db.transaction(async (tx) => {
        const current = await locked(tx, id);
        if (!current) return undefined;
        const next = await apply(current);
        if (next === undefined) return current;
        const { id: _id, langCode: _langCode, ...fields } = next.manifest;
        await tx.update(gameManifestsTable).set(fields).where(eq(gameManifestsTable.id, id));
        await tx.delete(gameManifestEntriesTable).where(eq(gameManifestEntriesTable.manifestId, id));
        await insertEntries(
          tx,
          next.entries.map((entry) => ({ ...entry, manifestId: id })),
        );
        return locked(tx, id);
      }),

    remove: (id, check) =>
      db.transaction(async (tx) => {
        const current = await locked(tx, id);
        if (!current) return false;
        check(current);
        await tx.delete(gameManifestEntriesTable).where(eq(gameManifestEntriesTable.manifestId, id));
        await tx.delete(gameManifestsTable).where(eq(gameManifestsTable.id, id));
        return true;
      }),

    deleteByLanguage: (langCode) => db.transaction((tx) => deleteGameManifestsOfLanguage(tx, langCode)),
  };
}
