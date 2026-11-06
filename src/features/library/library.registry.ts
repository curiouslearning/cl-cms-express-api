import { and, eq, isNull } from 'drizzle-orm';
import { atomic, type AssetRegistryWriter, type DbTx, type MockUnit } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { baseKeyOf, candidateKey } from './library.keys';
import { byKey, type LibraryAssetRecord, type LibraryRepository } from './library.repository';
import { libraryAssetsTable } from './library.schema';

/** Postgres: the registry writer for the transaction of the asset's own write. */
export function createPostgresRegistryWriter(): AssetRegistryWriter<DbTx> {
  return {
    register: async (tx, entry) => {
      const exists = async (): Promise<boolean> =>
        (await tx.select({ id: libraryAssetsTable.id }).from(libraryAssetsTable).where(eq(libraryAssetsTable.id, entry.id))).length > 0;
      if (await exists()) return;
      const base = baseKeyOf(entry.languageCode, entry.type, entry.text);
      // A racing transaction holding the same key makes the insert wait for its commit, then take the next suffix;
      // nothing is aborted by a unique violation.
      for (let attempt = 1; ; attempt += 1) {
        const [row] = await tx
          .insert(libraryAssetsTable)
          .values({
            id: entry.id,
            languageCode: entry.languageCode,
            assetType: entry.type,
            key: candidateKey(base, attempt),
            text: entry.text,
            contentFingerprint: entry.contentFingerprint,
            audioFingerprint: entry.audioFingerprint,
            createdAt: entry.at,
            updatedAt: entry.at,
            retiredAt: null,
          })
          .onConflictDoNothing()
          .returning({ id: libraryAssetsTable.id });
        if (row) return;
        if (await exists()) return;
      }
    },
    touch: async (tx, id, change) => {
      const rows = await tx
        .update(libraryAssetsTable)
        .set({
          ...(change.text === undefined ? {} : { text: change.text }),
          contentFingerprint: change.contentFingerprint,
          audioFingerprint: change.audioFingerprint,
          updatedAt: change.at,
        })
        .where(and(eq(libraryAssetsTable.id, id), isNull(libraryAssetsTable.retiredAt)))
        .returning({ id: libraryAssetsTable.id });
      if (rows.length === 0) throw new Error(`Asset ${id} has no live registry row`);
    },
    retire: async (tx, id, at) => {
      const rows = await tx
        .update(libraryAssetsTable)
        .set({ retiredAt: at, updatedAt: at })
        .where(and(eq(libraryAssetsTable.id, id), isNull(libraryAssetsTable.retiredAt)))
        .returning({ id: libraryAssetsTable.id });
      if (rows.length > 0) return;
      const [existing] = await tx.select({ id: libraryAssetsTable.id }).from(libraryAssetsTable).where(eq(libraryAssetsTable.id, id));
      if (!existing) throw new Error(`Asset ${id} has no registry row`);
    },
    deleteByLanguage: async (tx, languageCode) => {
      await tx.delete(libraryAssetsTable).where(eq(libraryAssetsTable.languageCode, languageCode));
    },
  };
}

export function createPostgresLibraryRepository(db: Database): LibraryRepository {
  return {
    findAsset: async (id) => (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.id, id)))[0],
    listAssets: async (languageCode) =>
      (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.languageCode, languageCode))).sort(byKey),
  };
}

/** The in-memory registry the mocks share: rows plus a writer whose changes undo with their `MockUnit`. */
export interface MockRegistry {
  writer: AssetRegistryWriter<MockUnit>;
  repository: LibraryRepository;
  /** Runs `work` all-or-nothing over the registry and anything else that registers undo steps. */
  atomically: typeof atomic;
}

export function createMockRegistry(): MockRegistry {
  const rows = new Map<string, LibraryAssetRecord>();
  const keyTaken = (languageCode: string, key: string): boolean =>
    [...rows.values()].some((row) => row.languageCode === languageCode && row.key === key);

  const writer: AssetRegistryWriter<MockUnit> = {
    register: (unit, entry) => {
      if (rows.has(entry.id)) return Promise.resolve();
      const base = baseKeyOf(entry.languageCode, entry.type, entry.text);
      let attempt = 1;
      while (keyTaken(entry.languageCode, candidateKey(base, attempt))) attempt += 1;
      rows.set(entry.id, {
        id: entry.id,
        languageCode: entry.languageCode,
        assetType: entry.type,
        key: candidateKey(base, attempt),
        text: entry.text,
        contentFingerprint: entry.contentFingerprint,
        audioFingerprint: entry.audioFingerprint,
        createdAt: entry.at,
        updatedAt: entry.at,
        retiredAt: null,
      });
      unit.undo.push(() => rows.delete(entry.id));
      return Promise.resolve();
    },
    touch: (unit, id, change) => {
      const row = rows.get(id);
      if (!row || row.retiredAt !== null) return Promise.reject(new Error(`Asset ${id} has no live registry row`));
      const before = { ...row };
      Object.assign(row, {
        ...(change.text === undefined ? {} : { text: change.text }),
        contentFingerprint: change.contentFingerprint,
        audioFingerprint: change.audioFingerprint,
        updatedAt: change.at,
      });
      unit.undo.push(() => Object.assign(row, before));
      return Promise.resolve();
    },
    retire: (unit, id, at) => {
      const row = rows.get(id);
      if (!row) return Promise.reject(new Error(`Asset ${id} has no registry row`));
      if (row.retiredAt !== null) return Promise.resolve();
      const before = { ...row };
      row.retiredAt = at;
      row.updatedAt = at;
      unit.undo.push(() => Object.assign(row, before));
      return Promise.resolve();
    },
    deleteByLanguage: (unit, languageCode) => {
      for (const row of [...rows.values()]) {
        if (row.languageCode !== languageCode) continue;
        rows.delete(row.id);
        unit.undo.push(() => rows.set(row.id, row));
      }
      return Promise.resolve();
    },
  };

  const repository: LibraryRepository = {
    findAsset: (id) => Promise.resolve(structuredClone(rows.get(id))),
    listAssets: (languageCode) =>
      Promise.resolve(structuredClone([...rows.values()].filter((row) => row.languageCode === languageCode)).sort(byKey)),
  };

  return { writer, repository, atomically: atomic };
}
