import { and, count, eq, isNull } from 'drizzle-orm';
import { atomic, noRegistry, type AssetRegistryWriter, type DbTx, type MockUnit } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { isUniqueViolation } from '@/shared/db/rows';
import { sentenceFacts, syllableFacts } from './library.facts';
import { baseKeyOf, candidateKey } from './library.keys';
import {
  byKey,
  byTextThenId,
  type LibraryAssetRecord,
  type LibraryRepository,
  type NoLanguage,
  type NotFound,
  type Referenced,
  type SentenceRecord,
  type SyllableRecord,
  type Taken,
  type TextAssetRepository,
} from './library.repository';
import { libraryAssetsTable, librarySnapshotsTable, sentencesTable, syllablesTable } from './library.schema';
import { createMockSnapshots, createPostgresSnapshots } from './library.snapshots.repository';
import { createMockTextAssets } from './library.textassets.mock';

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

/** What the library's own writes need from other features (wired in src/shared/data/repositories.ts). */
export interface PostgresLibraryOptions {
  /** The registry writer, called inside every asset write's transaction. Default: none. */
  registry?: AssetRegistryWriter<DbTx>;
  /** Locks the language row FOR SHARE in the write's transaction and says whether it exists. Default: every language exists. */
  lockLanguage?: (tx: DbTx, code: string) => Promise<boolean>;
  /** Counts contents whose live versions reference any target, inside the delete's transaction (apps' `countReferencesIn`). */
  countReferences?: (tx: DbTx, targets: readonly { type: string; id: string }[]) => Promise<number>;
  /** Runs after a snapshot row is written and before its items (tests inject a failure to prove the rollback). */
  beforeSnapshotItems?: () => Promise<void>;
}

/** Rows the library owns in a language, inside the caller's transaction (the language delete guard). */
export async function countLibraryRows(tx: Pick<Database, 'select'>, languageCode: string): Promise<number> {
  const [syllables] = await tx.select({ n: count() }).from(syllablesTable).where(eq(syllablesTable.languageCode, languageCode));
  const [sentences] = await tx.select({ n: count() }).from(sentencesTable).where(eq(sentencesTable.languageCode, languageCode));
  const [snapshots] = await tx.select({ n: count() }).from(librarySnapshotsTable).where(eq(librarySnapshotsTable.languageCode, languageCode));
  return (syllables?.n ?? 0) + (sentences?.n ?? 0) + (snapshots?.n ?? 0);
}

export function createPostgresLibraryRepository(
  db: Database,
  {
    registry = noRegistry<DbTx>(),
    lockLanguage = () => Promise.resolve(true),
    countReferences = () => Promise.resolve(0),
    beforeSnapshotItems = () => Promise.resolve(),
  }: PostgresLibraryOptions = {},
): LibraryRepository {
  const findSyllable = async (id: string) => (await db.select().from(syllablesTable).where(eq(syllablesTable.id, id)))[0];

  const syllables: TextAssetRepository<SyllableRecord> = {
    list: async (languageCode) =>
      (await db.select().from(syllablesTable).where(eq(syllablesTable.languageCode, languageCode))).sort(byTextThenId),
    find: findSyllable,
    insert: (row) =>
      db.transaction(async (tx): Promise<SyllableRecord | Taken | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return 'no-language';
        const [inserted] = await tx.insert(syllablesTable).values(row).onConflictDoNothing().returning();
        if (!inserted) return 'taken';
        await registry.register(tx, { id: inserted.id, languageCode: inserted.languageCode, type: 'syllable', ...syllableFacts(inserted), at: inserted.createdAt });
        return inserted;
      }),
    update: async (id, patch) => {
      if (Object.keys(patch).length === 0) return (await findSyllable(id)) ?? 'not-found';
      try {
        return await db.transaction(async (tx): Promise<SyllableRecord | NotFound> => {
          const [updated] = await tx.update(syllablesTable).set(patch).where(eq(syllablesTable.id, id)).returning();
          if (!updated) return 'not-found';
          await registry.touch(tx, id, { ...syllableFacts(updated), at: patch.updatedAt ?? new Date() });
          return updated;
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) return 'taken';
        throw error;
      }
    },
    delete: (id) =>
      db.transaction(async (tx): Promise<SyllableRecord | NotFound | Referenced> => {
        const [row] = await tx.select().from(syllablesTable).where(eq(syllablesTable.id, id)).for('update');
        if (!row) return 'not-found';
        const referenced = await countReferences(tx, [{ type: 'syllable', id }]);
        if (referenced > 0) return { referenced };
        await tx.delete(syllablesTable).where(eq(syllablesTable.id, id));
        await registry.retire(tx, id, new Date());
        return row;
      }),
    count: async (languageCode) =>
      (await db.select({ n: count() }).from(syllablesTable).where(eq(syllablesTable.languageCode, languageCode)))[0]?.n ?? 0,
  };

  const findSentence = async (id: string) => (await db.select().from(sentencesTable).where(eq(sentencesTable.id, id)))[0];

  const sentences: TextAssetRepository<SentenceRecord> = {
    list: async (languageCode) =>
      (await db.select().from(sentencesTable).where(eq(sentencesTable.languageCode, languageCode))).sort(byTextThenId),
    find: findSentence,
    insert: (row) =>
      db.transaction(async (tx): Promise<SentenceRecord | Taken | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return 'no-language';
        const [inserted] = await tx.insert(sentencesTable).values(row).onConflictDoNothing().returning();
        if (!inserted) return 'taken';
        await registry.register(tx, { id: inserted.id, languageCode: inserted.languageCode, type: 'sentence', ...sentenceFacts(inserted), at: inserted.createdAt });
        return inserted;
      }),
    update: async (id, patch) => {
      if (Object.keys(patch).length === 0) return (await findSentence(id)) ?? 'not-found';
      try {
        return await db.transaction(async (tx): Promise<SentenceRecord | NotFound> => {
          const [updated] = await tx.update(sentencesTable).set(patch).where(eq(sentencesTable.id, id)).returning();
          if (!updated) return 'not-found';
          await registry.touch(tx, id, { ...sentenceFacts(updated), at: patch.updatedAt ?? new Date() });
          return updated;
        });
      } catch (error: unknown) {
        if (isUniqueViolation(error)) return 'taken';
        throw error;
      }
    },
    delete: (id) =>
      db.transaction(async (tx): Promise<SentenceRecord | NotFound | Referenced> => {
        const [row] = await tx.select().from(sentencesTable).where(eq(sentencesTable.id, id)).for('update');
        if (!row) return 'not-found';
        const referenced = await countReferences(tx, [{ type: 'sentence', id }]);
        if (referenced > 0) return { referenced };
        await tx.delete(sentencesTable).where(eq(sentencesTable.id, id));
        await registry.retire(tx, id, new Date());
        return row;
      }),
    count: async (languageCode) =>
      (await db.select({ n: count() }).from(sentencesTable).where(eq(sentencesTable.languageCode, languageCode)))[0]?.n ?? 0,
  };

  return {
    findAsset: async (id) => (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.id, id)))[0],
    listAssets: async (languageCode) =>
      (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.languageCode, languageCode))).sort(byKey),
    syllables,
    sentences,
    snapshots: createPostgresSnapshots(db, { lockLanguage, beforeSnapshotItems }),
  };
}

/** The in-memory registry the mocks share: rows plus a writer whose changes undo with their `MockUnit`. */
export interface MockRegistry {
  writer: AssetRegistryWriter<MockUnit>;
  repository: LibraryRepository;
  /** Runs `work` all-or-nothing over the registry and anything else that registers undo steps. */
  atomically: typeof atomic;
}

/** What the in-memory library's own writes need from other features (wired in src/shared/data/repositories.ts). */
export interface MockLibraryOptions {
  languageExists?: (code: string) => Promise<boolean>;
  /** Serialises work per language with the other mocks (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
  countReferences?: (targets: readonly { type: string; id: string }[]) => Promise<number>;
  /** Wraps the writer the library's own writes call (tests inject failures to prove rollback). */
  wrapWriter?: (writer: AssetRegistryWriter<MockUnit>) => AssetRegistryWriter<MockUnit>;
  /** Runs after a snapshot row is written and before its items (tests inject a failure to prove the rollback). */
  beforeSnapshotItems?: () => Promise<void>;
}

export function createMockRegistry({
  languageExists = () => Promise.resolve(true),
  lockLanguage = (_code, run) => run(),
  countReferences = () => Promise.resolve(0),
  wrapWriter = (inner) => inner,
  beforeSnapshotItems = () => Promise.resolve(),
}: MockLibraryOptions = {}): MockRegistry {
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

  const registryWriter = wrapWriter(writer);
  const copy = <T>(value: T): T => structuredClone(value);
  const textAssetDeps = { writer: registryWriter, languageExists, lockLanguage, countReferences };
  const syllables = createMockTextAssets<SyllableRecord>({ ...textAssetDeps, type: 'syllable', facts: syllableFacts });
  const sentences = createMockTextAssets<SentenceRecord>({ ...textAssetDeps, type: 'sentence', facts: sentenceFacts });

  const repository: LibraryRepository = {
    findAsset: (id) => Promise.resolve(copy(rows.get(id))),
    listAssets: (languageCode) =>
      Promise.resolve(copy([...rows.values()].filter((row) => row.languageCode === languageCode)).sort(byKey)),
    syllables,
    sentences,
    snapshots: createMockSnapshots({
      liveRows: (languageCode) => [...rows.values()].filter((row) => row.languageCode === languageCode && row.retiredAt === null).map((row) => structuredClone(row)),
      languageExists,
      lockLanguage,
      beforeSnapshotItems,
    }),
  };

  return { writer, repository, atomically: atomic };
}
