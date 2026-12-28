import { and, count, eq, inArray, isNotNull, isNull, notExists } from 'drizzle-orm';
import { atomic, noRegistry, type AssetRegistryWriter, type AssetType, type DbTx, type MockUnit, type SoundAudio } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { sentenceFacts, syllableFacts, uiTextFacts } from './library.facts';
import { baseKeyOf, candidateKey } from './library.keys';
import {
  byKey,
  byPositionThenKey,
  type LibraryAssetRecord,
  type LibraryRepository,
  type SentenceRecord,
  type SyllableRecord,
  type UiTextRecord,
  type UiTextRepository,
} from './library.repository';
import { libraryAssetsTable, libraryAudioVersionsTable, libraryGraphemeAudioTable, librarySnapshotsTable, sentencesTable, syllablesTable, uiTextsTable } from './library.schema';
import { createMockSnapshots, createPostgresSnapshots } from './library.snapshots.repository';
import { createMockTextAssets } from './library.textassets.mock';
import { createPostgresTextAssets } from './library.textassets.postgres';

/** The asset types of the completeness counts (spec 020); syllables are not part of them. */
const COUNTED_TYPES: readonly AssetType[] = ['grapheme', 'phoneme', 'word', 'sentence'];

/** Postgres: the registry writer for the transaction of the asset's own write. */
export function createPostgresRegistryWriter(): AssetRegistryWriter<DbTx> {
  /** The fingerprint is a hash of these, so the same one always has the same sounds: the first write stays. */
  const keepSoundAudio = async (tx: DbTx, graphemeId: string, languageCode: string, facts: { audioFingerprint: string | null; soundAudio?: readonly SoundAudio[] | undefined }): Promise<void> => {
    if (facts.audioFingerprint === null || !facts.soundAudio) return;
    await tx.insert(libraryGraphemeAudioTable).values({ fingerprint: facts.audioFingerprint, graphemeId, languageCode, sounds: [...facts.soundAudio] }).onConflictDoNothing();
  };
  return {
    register: async (tx, entry) => {
      const exists = async (): Promise<boolean> =>
        (await tx.select({ id: libraryAssetsTable.id }).from(libraryAssetsTable).where(eq(libraryAssetsTable.id, entry.id))).length > 0;
      if (await exists()) return;
      await keepSoundAudio(tx, entry.id, entry.languageCode, entry);
      const base = baseKeyOf(entry.languageCode, entry.type, entry.keyText ?? entry.text);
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
        .returning({ languageCode: libraryAssetsTable.languageCode });
      const [row] = rows;
      if (!row) throw new Error(`Asset ${id} has no live registry row`);
      await keepSoundAudio(tx, id, row.languageCode, change);
    },
    keepSoundAudio: (tx, grapheme) => keepSoundAudio(tx, grapheme.id, grapheme.languageCode, grapheme),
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
  const [uiTexts] = await tx.select({ n: count() }).from(uiTextsTable).where(eq(uiTextsTable.languageCode, languageCode));
  const [snapshots] = await tx.select({ n: count() }).from(librarySnapshotsTable).where(eq(librarySnapshotsTable.languageCode, languageCode));
  // The recordings last (Git Issue #39): one whose word was deleted meanwhile was recorded before that delete committed.
  const [versions] = await tx.select({ n: count() }).from(libraryAudioVersionsTable).where(eq(libraryAudioVersionsTable.languageCode, languageCode));
  const [soundAudio] = await tx.select({ n: count() }).from(libraryGraphemeAudioTable).where(eq(libraryGraphemeAudioTable.languageCode, languageCode));
  return (syllables?.n ?? 0) + (sentences?.n ?? 0) + (uiTexts?.n ?? 0) + (snapshots?.n ?? 0) + (versions?.n ?? 0) + (soundAudio?.n ?? 0);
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
  const textAssetDeps = { db, registry, lockLanguage, countReferences };
  const syllables = createPostgresTextAssets<SyllableRecord>(syllablesTable, 'syllable', syllableFacts, textAssetDeps);
  const sentences = createPostgresTextAssets<SentenceRecord>(sentencesTable, 'sentence', sentenceFacts, textAssetDeps);
  const uiTexts: UiTextRepository = {
    ...createPostgresTextAssets<UiTextRecord>(uiTextsTable, 'ui_text', uiTextFacts, textAssetDeps, { order: byPositionThenKey }),
    withKey: async (uiKey) => (await db.select().from(uiTextsTable).where(eq(uiTextsTable.uiKey, uiKey))).sort(byPositionThenKey),
  };

  return {
    findAsset: async (id) => (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.id, id)))[0],
    findAssetByKey: async (key) =>
      (await db.select().from(libraryAssetsTable).where(and(eq(libraryAssetsTable.key, key), isNull(libraryAssetsTable.retiredAt))))[0],
    soundAudioOf: async (audioFingerprint) =>
      (await db.select({ sounds: libraryGraphemeAudioTable.sounds }).from(libraryGraphemeAudioTable).where(eq(libraryGraphemeAudioTable.fingerprint, audioFingerprint)))[0]?.sounds,
    countSoundAudio: (languageCode) => db.select({ n: count() }).from(libraryGraphemeAudioTable).where(eq(libraryGraphemeAudioTable.languageCode, languageCode)).then(([row]) => row?.n ?? 0),
    graphemesWithoutSoundAudio: async (languageCode) =>
      (
        await db
          .select({ id: libraryAssetsTable.id })
          .from(libraryAssetsTable)
          .where(
            and(
              eq(libraryAssetsTable.languageCode, languageCode),
              eq(libraryAssetsTable.assetType, 'grapheme'),
              isNull(libraryAssetsTable.retiredAt),
              isNotNull(libraryAssetsTable.audioFingerprint),
              notExists(db.select().from(libraryGraphemeAudioTable).where(eq(libraryGraphemeAudioTable.fingerprint, libraryAssetsTable.audioFingerprint))),
            ),
          )
      ).map((row) => row.id),
    listAssets: async (languageCode) =>
      (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.languageCode, languageCode))).sort(byKey),
    countLive: async (languageCodes) => {
      if (languageCodes?.length === 0) return new Map();
      const grouped = await db
        .select({ code: libraryAssetsTable.languageCode, type: libraryAssetsTable.assetType, n: count() })
        .from(libraryAssetsTable)
        .where(
          and(
            isNull(libraryAssetsTable.retiredAt),
            inArray(libraryAssetsTable.assetType, [...COUNTED_TYPES]),
            languageCodes ? inArray(libraryAssetsTable.languageCode, [...languageCodes]) : undefined,
          ),
        )
        .groupBy(libraryAssetsTable.languageCode, libraryAssetsTable.assetType);
      const result = new Map<string, Partial<Record<AssetType, number>>>();
      for (const { code, type, n } of grouped) {
        result.set(code, { ...result.get(code), [type as AssetType]: n });
      }
      return result;
    },
    syllables,
    sentences,
    uiTexts,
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
  const soundAudio = new Map<string, SoundAudio[]>();
  const soundAudioLanguages = new Map<string, string>();
  const keepSoundAudio = (unit: MockUnit, languageCode: string, facts: { audioFingerprint: string | null; soundAudio?: readonly SoundAudio[] | undefined }): void => {
    const { audioFingerprint } = facts;
    if (audioFingerprint === null || !facts.soundAudio || soundAudio.has(audioFingerprint)) return;
    soundAudio.set(audioFingerprint, [...facts.soundAudio]);
    soundAudioLanguages.set(audioFingerprint, languageCode);
    unit.undo.push(() => {
      soundAudio.delete(audioFingerprint);
      soundAudioLanguages.delete(audioFingerprint);
    });
  };
  const keyTaken = (languageCode: string, key: string): boolean =>
    [...rows.values()].some((row) => row.languageCode === languageCode && row.key === key);

  const writer: AssetRegistryWriter<MockUnit> = {
    register: (unit, entry) => {
      if (rows.has(entry.id)) return Promise.resolve();
      const base = baseKeyOf(entry.languageCode, entry.type, entry.keyText ?? entry.text);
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
      keepSoundAudio(unit, entry.languageCode, entry);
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
      keepSoundAudio(unit, row.languageCode, change);
      return Promise.resolve();
    },
    keepSoundAudio: (unit, grapheme) => {
      keepSoundAudio(unit, grapheme.languageCode, grapheme);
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
  // UI text is unique by its app key: the same text may stand under several keys ("Cancel").
  const uiTextRows = createMockTextAssets<UiTextRecord>({ ...textAssetDeps, type: 'ui_text', facts: uiTextFacts, slotOf: (row) => row.uiKey, order: byPositionThenKey });
  const uiTexts: UiTextRepository = { ...uiTextRows, withKey: (uiKey) => uiTextRows.rowsWhere((row) => row.uiKey === uiKey) };

  const repository: LibraryRepository = {
    findAsset: (id) => Promise.resolve(copy(rows.get(id))),
    findAssetByKey: (key) => Promise.resolve(copy([...rows.values()].find((row) => row.key === key && row.retiredAt === null))),
    soundAudioOf: (audioFingerprint) => Promise.resolve(copy(soundAudio.get(audioFingerprint))),
    countSoundAudio: (languageCode) => Promise.resolve([...soundAudioLanguages.values()].filter((code) => code === languageCode).length),
    graphemesWithoutSoundAudio: (languageCode) =>
      Promise.resolve(
        [...rows.values()]
          .filter((row) => row.languageCode === languageCode && row.assetType === 'grapheme' && row.retiredAt === null && row.audioFingerprint !== null && !soundAudio.has(row.audioFingerprint))
          .map((row) => row.id),
      ),
    listAssets: (languageCode) =>
      Promise.resolve(copy([...rows.values()].filter((row) => row.languageCode === languageCode)).sort(byKey)),
    countLive: (languageCodes) => {
      const result = new Map<string, Partial<Record<AssetType, number>>>();
      for (const row of rows.values()) {
        const type = row.assetType as AssetType;
        if (row.retiredAt !== null || !COUNTED_TYPES.includes(type) || (languageCodes && !languageCodes.includes(row.languageCode))) continue;
        const byType = result.get(row.languageCode) ?? {};
        byType[type] = (byType[type] ?? 0) + 1;
        result.set(row.languageCode, byType);
      }
      return Promise.resolve(result);
    },
    syllables,
    sentences,
    uiTexts,
    snapshots: createMockSnapshots({
      liveRows: (languageCode) => [...rows.values()].filter((row) => row.languageCode === languageCode && row.retiredAt === null).map((row) => structuredClone(row)),
      languageExists,
      lockLanguage,
      beforeSnapshotItems,
    }),
  };

  return { writer, repository, atomically: atomic };
}
