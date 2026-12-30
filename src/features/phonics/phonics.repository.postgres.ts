import { and, count, eq, inArray, max } from 'drizzle-orm';
import { noRegistry, type AssetRegistryWriter, type DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { inChunks, insertMissing, isUniqueViolation, single } from '@/shared/db/rows';
import { asTransaction, BatchError } from '@/shared/data/unit-of-work';
import type { BatchRegistryFacts } from './phonics.batch';
import { phonicsFixtures } from './phonics.fixtures';
import {
  byLabel,
  byPosition,
  bySortOrder,
  byText,
  normalizeTags,
  type GraphemeRecord,
  type InUse,
  type Missing,
  type NoLanguage,
  type NotFound,
  type Referenced,
  type ReferenceTargetKey,
  type PhonemeRecord,
  type PhonicsRepository,
  type PhonicsSeed,
  type SoundRecord,
  type Taken,
  type WordRecord,
} from './phonics.repository';
import { graphemeFacts, phonemeFacts, wordFacts, type RegistryFacts } from './phonics.registry';
import { graphemeSoundsTable, graphemesTable, phonemesTable, wordSegmentsTable, wordsTable } from './phonics.schema';

const NOT_FOUND: NotFound = 'not-found';
const TAKEN: Taken = 'taken';
const MISSING: Missing = 'missing';
const IN_USE: InUse = 'in-use';
const NO_LANGUAGE: NoLanguage = 'no-language';

/** The query surface shared by the database and a transaction. */
type Queries = Pick<Database, 'select' | 'insert' | 'update' | 'delete'>;
type Strength = 'share' | 'update';

/** Runs a write; a unique violation (a rename to a taken key, even a racing one) becomes `taken`. */
async function orTaken<T>(write: () => Promise<T>): Promise<T | Taken> {
  try {
    return await write();
  } catch (error: unknown) {
    if (isUniqueViolation(error)) return TAKEN;
    throw error;
  }
}

const lockGrapheme = async (tx: Queries, id: string, strength: Strength): Promise<GraphemeRecord | undefined> =>
  (await tx.select().from(graphemesTable).where(eq(graphemesTable.id, id)).for(strength))[0];

const lockPhoneme = async (tx: Queries, id: string, strength: Strength): Promise<PhonemeRecord | undefined> =>
  (await tx.select().from(phonemesTable).where(eq(phonemesTable.id, id)).for(strength))[0];

/** Locks the sounds that exist among `ids`, in id order (one lock order everywhere avoids deadlocks). */
const lockSounds = async (tx: Queries, ids: readonly string[], strength: Strength): Promise<SoundRecord[]> =>
  ids.length === 0
    ? []
    : tx
        .select()
        .from(graphemeSoundsTable)
        .where(inArray(graphemeSoundsTable.id, [...new Set(ids)]))
        .orderBy(graphemeSoundsTable.id)
        .for(strength);

/** True when a word segment uses one of the sounds. */
const segmentUses = async (tx: Queries, soundIds: readonly string[]): Promise<boolean> =>
  soundIds.length > 0 &&
  (
    await tx
      .select({ wordId: wordSegmentsTable.wordId })
      .from(wordSegmentsTable)
      .where(inArray(wordSegmentsTable.soundId, [...soundIds]))
      .limit(1)
  ).length > 0;

/** True when every sound exists; locks them `FOR SHARE` until the transaction ends. */
const soundsExist = async (tx: Queries, soundIds: readonly string[]): Promise<boolean> =>
  (await lockSounds(tx, soundIds, 'share')).length === new Set(soundIds).size;

const insertSegments = async (tx: Queries, wordId: string, soundIds: readonly string[]): Promise<void> => {
  if (soundIds.length === 0) return;
  await tx.insert(wordSegmentsTable).values(soundIds.map((soundId, position) => ({ wordId, position, soundId })));
};

type BatchTable = typeof graphemesTable | typeof phonemesTable | typeof wordsTable | typeof graphemeSoundsTable;

/** Locks the rows that exist among `ids` (sorted by id, one lock order everywhere) and returns their ids. */
async function lockedIds(tx: Queries, table: BatchTable, ids: readonly string[], strength: Strength): Promise<Set<string>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Set();
  const rows = await tx.select({ id: table.id }).from(table).where(inArray(table.id, wanted)).orderBy(table.id).for(strength);
  return new Set(rows.map((row) => row.id));
}

/**
 * Updates rows by id inside the caller's transaction: all rows are locked first (sorted by id), then each non-empty
 * patch is written; a missing row is `not-found` and a taken unique key is `taken`, both at the item's index.
 */
async function updateEach<P extends { updatedAt?: Date }>(
  tx: Queries,
  table: BatchTable,
  updates: readonly { id: string; patch: P }[],
  prepare: (patch: P) => object,
): Promise<void> {
  const present = await lockedIds(tx, table, updates.map((u) => u.id), 'update');
  for (const [index, { id, patch }] of updates.entries()) {
    if (!present.has(id)) throw new BatchError(index, NOT_FOUND);
    if (Object.keys(patch).length === 0) continue;
    try {
      await tx.update(table).set(prepare(patch)).where(eq(table.id, id));
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new BatchError(index, TAKEN);
      throw error;
    }
  }
}

export interface PostgresPhonicsOptions {
  /**
   * Counts the contents whose live versions reference any target, inside the delete's transaction (the apps feature's
   * `countReferencesIn`, wired in src/shared/data/repositories.ts). Default: nothing is referenced.
   */
  countReferences?: (tx: DbTx, targets: readonly ReferenceTargetKey[]) => Promise<number>;
  /**
   * The asset registry writer (spec 019), called inside the transaction of every asset write so the asset and its
   * registry row commit together. Default: none (a repository used on its own).
   */
  registry?: AssetRegistryWriter<DbTx>;
  /**
   * Locks the language row FOR SHARE inside the insert's transaction and says whether it exists (the languages
   * feature's `lockLanguageForShare`, wired in src/shared/data/repositories.ts). Default: every language exists.
   */
  lockLanguage?: (tx: Pick<Database, 'select'>, code: string) => Promise<boolean>;
}

const countIn = async (
  tx: Pick<Database, 'select'>,
  table: typeof graphemesTable | typeof phonemesTable | typeof wordsTable,
  languageCode: string,
): Promise<number> => (await tx.select({ n: count() }).from(table).where(eq(table.languageCode, languageCode)))[0]?.n ?? 0;

/**
 * Graphemes + phonemes + words of a language, inside the caller's transaction: the languages feature counts them
 * after locking the language row, so a racing insert is either seen or refused.
 */
export async function countPhonicsRows(tx: Pick<Database, 'select'>, languageCode: string): Promise<number> {
  return (
    (await countIn(tx, graphemesTable, languageCode)) +
    (await countIn(tx, phonemesTable, languageCode)) +
    (await countIn(tx, wordsTable, languageCode))
  );
}

/**
 * Postgres implementation of PhonicsRepository; behaves like the mock (phonics.repository.feature). A write that
 * references rows locks them `FOR SHARE`; a guarded delete locks its row `FOR UPDATE` before looking for references,
 * so a racing reference either sees the row gone or is seen by the delete (research R3).
 */
export function createPostgresPhonicsRepository(
  db: Database,
  { lockLanguage = () => Promise.resolve(true), registry = noRegistry<DbTx>(), countReferences = () => Promise.resolve(0) }: PostgresPhonicsOptions = {},
): PhonicsRepository {
  const findGrapheme = async (id: string) => (await db.select().from(graphemesTable).where(eq(graphemesTable.id, id)))[0];
  const findPhoneme = async (id: string) => (await db.select().from(phonemesTable).where(eq(phonemesTable.id, id)))[0];
  const findSound = async (id: string) =>
    (await db.select().from(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id)))[0];

  /** Locks the language row of every row's language (once each, in code order) and fails at the first row whose language is gone. */
  const lockLanguages = async (tx: DbTx, rows: readonly { languageCode: string }[]): Promise<void> => {
    const checked = new Set<string>();
    const first = new Map<string, number>();
    rows.forEach((row, index) => first.has(row.languageCode) || first.set(row.languageCode, index));
    for (const code of [...first.keys()].sort()) {
      if (!(await lockLanguage(tx, code))) throw new BatchError(first.get(code) ?? 0, NO_LANGUAGE);
      checked.add(code);
    }
  };

  const findWord = async (id: string) => (await db.select().from(wordsTable).where(eq(wordsTable.id, id)))[0];

  /**
   * Registers or touches an asset's registry row from its current rows, inside the write's transaction. The grapheme
   * row is locked `FOR UPDATE` before its sounds are read, so two writes to sibling sounds recompute one after the
   * other and the registry ends with the facts of the committed rows. Lock order everywhere: grapheme, sounds, registry.
   */
  const syncGrapheme = async (tx: DbTx, id: string, at: Date, mode: 'register' | 'touch'): Promise<void> => {
    const grapheme = await lockGrapheme(tx, id, 'update');
    if (!grapheme) return;
    const facts = graphemeFacts(grapheme, await tx.select().from(graphemeSoundsTable).where(eq(graphemeSoundsTable.graphemeId, id)));
    if (mode === 'register') await registry.register(tx, { id, languageCode: grapheme.languageCode, type: 'grapheme', ...facts, at });
    else await registry.touch(tx, id, { ...facts, at });
  };
  const syncPhoneme = async (tx: DbTx, id: string, at: Date, mode: 'register' | 'touch'): Promise<void> => {
    const [phoneme] = await tx.select().from(phonemesTable).where(eq(phonemesTable.id, id));
    if (!phoneme) return;
    const facts = phonemeFacts(phoneme);
    if (mode === 'register') await registry.register(tx, { id, languageCode: phoneme.languageCode, type: 'phoneme', ...facts, at });
    else await registry.touch(tx, id, { ...facts, at });
  };
  const syncWord = async (tx: DbTx, id: string, at: Date, mode: 'register' | 'touch'): Promise<void> => {
    const [word] = await tx.select().from(wordsTable).where(eq(wordsTable.id, id));
    if (!word) return;
    const segments = (await tx.select().from(wordSegmentsTable).where(eq(wordSegmentsTable.wordId, id))).sort(byPosition);
    const facts = wordFacts(word, segments.map((segment) => segment.soundId));
    if (mode === 'register') await registry.register(tx, { id, languageCode: word.languageCode, type: 'word', ...facts, at });
    else await registry.touch(tx, id, { ...facts, at });
  };

  return {
    listGraphemes: async (languageCode) =>
      (await db.select().from(graphemesTable).where(eq(graphemesTable.languageCode, languageCode))).sort(byText),
    findGrapheme,
    findGraphemeByText: async (languageCode, text) =>
      (
        await db
          .select()
          .from(graphemesTable)
          .where(and(eq(graphemesTable.languageCode, languageCode), eq(graphemesTable.text, text)))
      )[0],
    insertGrapheme: (row) =>
      db.transaction(async (tx): Promise<GraphemeRecord | Taken | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return NO_LANGUAGE;
        const inserted = (await tx.insert(graphemesTable).values(row).onConflictDoNothing().returning())[0];
        if (!inserted) return TAKEN;
        await syncGrapheme(tx, inserted.id, inserted.createdAt, 'register');
        return inserted;
      }),
    updateGrapheme: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findGrapheme(id)) ?? NOT_FOUND)
        : orTaken(() =>
            db.transaction(async (tx): Promise<GraphemeRecord | NotFound> => {
              if (!(await lockGrapheme(tx, id, 'update'))) return NOT_FOUND;
              const updated = (await tx.update(graphemesTable).set(patch).where(eq(graphemesTable.id, id)).returning())[0];
              if (!updated) return NOT_FOUND;
              await syncGrapheme(tx, id, patch.updatedAt ?? new Date(), 'touch');
              return updated;
            }),
          ),
    deleteGrapheme: (id) =>
      db.transaction(async (tx): Promise<{ grapheme: GraphemeRecord; sounds: SoundRecord[] } | NotFound | InUse | Referenced> => {
        const grapheme = await lockGrapheme(tx, id, 'update');
        if (!grapheme) return NOT_FOUND;
        // New sounds of this grapheme wait for the grapheme lock, so these are all of them.
        const sounds = await tx
          .select()
          .from(graphemeSoundsTable)
          .where(eq(graphemeSoundsTable.graphemeId, id))
          .orderBy(graphemeSoundsTable.id)
          .for('update');
        const referenced = await countReferences(tx, [
          { type: 'grapheme', id },
          ...sounds.map((sound): ReferenceTargetKey => ({ type: 'sound', id: sound.id })),
        ]);
        if (referenced > 0) return { referenced };
        if (await segmentUses(tx, sounds.map((sound) => sound.id))) return IN_USE;
        await tx.delete(graphemeSoundsTable).where(eq(graphemeSoundsTable.graphemeId, id));
        await tx.delete(graphemesTable).where(eq(graphemesTable.id, id));
        await registry.retire(tx, id, new Date());
        return { grapheme, sounds: sounds.sort(bySortOrder) };
      }),

    listPhonemes: async (languageCode) =>
      (await db.select().from(phonemesTable).where(eq(phonemesTable.languageCode, languageCode))).sort(byLabel),
    findPhoneme,
    findPhonemeByLabel: async (languageCode, label) =>
      (
        await db
          .select()
          .from(phonemesTable)
          .where(and(eq(phonemesTable.languageCode, languageCode), eq(phonemesTable.label, label)))
      )[0],
    insertPhoneme: (row) =>
      db.transaction(async (tx): Promise<PhonemeRecord | Taken | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return NO_LANGUAGE;
        const inserted = (await tx.insert(phonemesTable).values(row).onConflictDoNothing().returning())[0];
        if (!inserted) return TAKEN;
        await syncPhoneme(tx, inserted.id, inserted.createdAt, 'register');
        return inserted;
      }),
    updatePhoneme: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findPhoneme(id)) ?? NOT_FOUND)
        : orTaken(() =>
            db.transaction(async (tx): Promise<PhonemeRecord | NotFound> => {
              const updated = (await tx.update(phonemesTable).set(patch).where(eq(phonemesTable.id, id)).returning())[0];
              if (!updated) return NOT_FOUND;
              await syncPhoneme(tx, id, patch.updatedAt ?? new Date(), 'touch');
              return updated;
            }),
          ),
    deletePhoneme: (id) =>
      db.transaction(async (tx): Promise<PhonemeRecord | NotFound | InUse> => {
        const phoneme = await lockPhoneme(tx, id, 'update');
        if (!phoneme) return NOT_FOUND;
        const used = await tx
          .select({ id: graphemeSoundsTable.id })
          .from(graphemeSoundsTable)
          .where(eq(graphemeSoundsTable.phonemeId, id))
          .limit(1);
        if (used.length > 0) return IN_USE;
        await tx.delete(phonemesTable).where(eq(phonemesTable.id, id));
        await registry.retire(tx, id, new Date());
        return phoneme;
      }),

    listSounds: async (graphemeIds) =>
      graphemeIds.length === 0
        ? []
        : (await db.select().from(graphemeSoundsTable).where(inArray(graphemeSoundsTable.graphemeId, [...graphemeIds]))).sort(
            bySortOrder,
          ),
    findSound,
    findExisting: async (targets) => {
      const found = new Set<string>();
      for (const part of inChunks(targets)) {
        const ids = (type: ReferenceTargetKey['type']): string[] => part.filter((target) => target.type === type).map((target) => target.id);
        const [graphemeIds, wordIds, soundIds] = [ids('grapheme'), ids('word'), ids('sound')];
        if (graphemeIds.length > 0) {
          for (const { id } of await db.select({ id: graphemesTable.id }).from(graphemesTable).where(inArray(graphemesTable.id, graphemeIds))) found.add(`grapheme:${id}`);
        }
        if (wordIds.length > 0) {
          for (const { id } of await db.select({ id: wordsTable.id }).from(wordsTable).where(inArray(wordsTable.id, wordIds))) found.add(`word:${id}`);
        }
        if (soundIds.length > 0) {
          const rows = await db
            .select({ id: graphemeSoundsTable.id })
            .from(graphemeSoundsTable)
            .innerJoin(graphemesTable, eq(graphemesTable.id, graphemeSoundsTable.graphemeId))
            .where(inArray(graphemeSoundsTable.id, soundIds));
          for (const { id } of rows) found.add(`sound:${id}`);
        }
      }
      return found;
    },
    insertSound: (row) =>
      db.transaction(async (tx): Promise<SoundRecord | Taken | Missing> => {
        // The grapheme lock is `update` (not `share`): syncGrapheme needs it, and upgrading a share lock deadlocks.
        if (!(await lockGrapheme(tx, row.graphemeId, 'update')) || !(await lockPhoneme(tx, row.phonemeId, 'share'))) {
          return MISSING;
        }
        const inserted = (await tx.insert(graphemeSoundsTable).values(row).onConflictDoNothing().returning())[0];
        if (!inserted) return TAKEN;
        await syncGrapheme(tx, inserted.graphemeId, inserted.createdAt, 'touch');
        return inserted;
      }),
    updateSound: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findSound(id)) ?? NOT_FOUND)
        : orTaken(() =>
            db.transaction(async (tx): Promise<SoundRecord | NotFound | Missing> => {
              // Lock order as in deleteSound: the grapheme, then the sound.
              const [probe] = await tx.select({ graphemeId: graphemeSoundsTable.graphemeId }).from(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id));
              if (!probe) return NOT_FOUND;
              await lockGrapheme(tx, probe.graphemeId, 'update');
              if ((await lockSounds(tx, [id], 'update')).length === 0) return NOT_FOUND;
              if (patch.phonemeId !== undefined && !(await lockPhoneme(tx, patch.phonemeId, 'share'))) return MISSING;
              const updated = single(
                await tx.update(graphemeSoundsTable).set(patch).where(eq(graphemeSoundsTable.id, id)).returning(),
                'sound',
              );
              await syncGrapheme(tx, updated.graphemeId, patch.updatedAt ?? new Date(), 'touch');
              return updated;
            }),
          ),
    deleteSound: (id) =>
      db.transaction(async (tx): Promise<SoundRecord | NotFound | InUse | Referenced> => {
        // Lock order as in deleteGrapheme: the grapheme, then its sounds.
        const [probe] = await tx.select({ graphemeId: graphemeSoundsTable.graphemeId }).from(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id));
        if (!probe) return NOT_FOUND;
        await lockGrapheme(tx, probe.graphemeId, 'update');
        const [sound] = await lockSounds(tx, [id], 'update');
        if (!sound) return NOT_FOUND;
        const referenced = await countReferences(tx, [
          { type: 'sound', id },
          { type: 'grapheme', id: sound.graphemeId },
        ]);
        if (referenced > 0) return { referenced };
        if (await segmentUses(tx, [id])) return IN_USE;
        await tx.delete(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id));
        await syncGrapheme(tx, sound.graphemeId, new Date(), 'touch');
        return sound;
      }),

    listWords: async (languageCode) =>
      (await db.select().from(wordsTable).where(eq(wordsTable.languageCode, languageCode))).sort(byText),
    findWord,
    findWordByText: async (languageCode, text) =>
      (await db.select().from(wordsTable).where(and(eq(wordsTable.languageCode, languageCode), eq(wordsTable.text, text))))[0],
    listSegments: async (wordIds) =>
      wordIds.length === 0
        ? []
        : (await db.select().from(wordSegmentsTable).where(inArray(wordSegmentsTable.wordId, [...wordIds]))).sort(byPosition),
    insertWord: (row, soundIds) =>
      db.transaction(async (tx): Promise<WordRecord | Taken | Missing | NoLanguage> => {
        if (!(await lockLanguage(tx, row.languageCode))) return NO_LANGUAGE;
        if (!(await soundsExist(tx, soundIds))) return MISSING;
        const [word] = await tx.insert(wordsTable).values({ ...row, tags: normalizeTags(row.tags) }).onConflictDoNothing().returning();
        if (!word) return TAKEN;
        await insertSegments(tx, word.id, soundIds);
        await syncWord(tx, word.id, word.createdAt, 'register');
        return word;
      }),
    updateWord: (id, patch, soundIds) =>
      orTaken(() =>
        db.transaction(async (tx): Promise<WordRecord | NotFound | Missing> => {
          const [current] = await tx.select().from(wordsTable).where(eq(wordsTable.id, id)).for('update');
          if (!current) return NOT_FOUND;
          if (soundIds && !(await soundsExist(tx, soundIds))) return MISSING;
          const stored = patch.tags === undefined ? patch : { ...patch, tags: normalizeTags(patch.tags) };
          const word =
            Object.keys(patch).length === 0
              ? current
              : single(await tx.update(wordsTable).set(stored).where(eq(wordsTable.id, id)).returning(), 'word');
          if (soundIds) {
            await tx.delete(wordSegmentsTable).where(eq(wordSegmentsTable.wordId, id));
            await insertSegments(tx, id, soundIds);
          }
          if (Object.keys(patch).length > 0 || soundIds) await syncWord(tx, id, patch.updatedAt ?? new Date(), 'touch');
          return word;
        }),
      ),
    deleteWord: (id) =>
      db.transaction(async (tx): Promise<WordRecord | NotFound | Referenced> => {
        const [locked] = await tx.select().from(wordsTable).where(eq(wordsTable.id, id)).for('update');
        if (!locked) return NOT_FOUND;
        const referenced = await countReferences(tx, [{ type: 'word', id }]);
        if (referenced > 0) return { referenced };
        const [word] = await tx.delete(wordsTable).where(eq(wordsTable.id, id)).returning();
        if (!word) return NOT_FOUND;
        await tx.delete(wordSegmentsTable).where(eq(wordSegmentsTable.wordId, id));
        await registry.retire(tx, id, new Date());
        return word;
      }),

    countByLanguage: (languageCode) => countPhonicsRows(db, languageCode),

    // ---- batch writes: own table only, in the caller's transaction ----
    insertPhonemes: async (rows, handle) => {
      const tx = asTransaction(handle);
      await lockLanguages(tx, rows);
      for (const [index, row] of rows.entries()) {
        if (!(await tx.insert(phonemesTable).values(row).onConflictDoNothing().returning({ id: phonemesTable.id }))[0]) throw new BatchError(index, TAKEN);
      }
    },
    updatePhonemes: (updates, handle) => updateEach(asTransaction(handle), phonemesTable, updates, (patch) => patch),
    insertGraphemes: async (rows, handle) => {
      const tx = asTransaction(handle);
      await lockLanguages(tx, rows);
      for (const [index, row] of rows.entries()) {
        if (!(await tx.insert(graphemesTable).values(row).onConflictDoNothing().returning({ id: graphemesTable.id }))[0]) throw new BatchError(index, TAKEN);
      }
    },
    updateGraphemes: (updates, handle) => updateEach(asTransaction(handle), graphemesTable, updates, (patch) => patch),
    insertGraphemeSounds: async (rows, handle) => {
      const tx = asTransaction(handle);
      // Existing graphemes (an upsert adding sounds) are written under the per-language lock of `UnitOfWork.run({ language })`,
      // which serialises upserts of one language, and their rows are locked FOR UPDATE here and in `lockAssets`.
      // Lock order: graphemes (sorted), then phonemes (sorted): the unit never waits on a lock it holds the other half of.
      const graphemeIds = await lockedIds(tx, graphemesTable, rows.map((r) => r.graphemeId), 'update');
      const phonemeIds = await lockedIds(tx, phonemesTable, rows.map((r) => r.phonemeId), 'share');
      for (const [index, row] of rows.entries()) {
        if (!graphemeIds.has(row.graphemeId) || !phonemeIds.has(row.phonemeId)) throw new BatchError(index, MISSING);
        if (!(await tx.insert(graphemeSoundsTable).values(row).onConflictDoNothing().returning({ id: graphemeSoundsTable.id }))[0]) throw new BatchError(index, TAKEN);
      }
    },
    updateGraphemeSounds: (updates, handle) => updateEach(asTransaction(handle), graphemeSoundsTable, updates, (patch) => patch),
    lockAssets: async (kind, ids, handle) => {
      await lockedIds(asTransaction(handle), kind === 'phoneme' ? phonemesTable : kind === 'grapheme' ? graphemesTable : wordsTable, ids, 'update');
    },
    nextSoundOrders: async (graphemeIds, handle) => {
      const wanted = [...new Set(graphemeIds)];
      if (wanted.length === 0) return new Map();
      const rows = await asTransaction(handle)
        .select({ graphemeId: graphemeSoundsTable.graphemeId, highest: max(graphemeSoundsTable.sortOrder) })
        .from(graphemeSoundsTable)
        .where(inArray(graphemeSoundsTable.graphemeId, wanted))
        .groupBy(graphemeSoundsTable.graphemeId);
      return new Map(rows.map((row) => [row.graphemeId, (row.highest ?? -1) + 1]));
    },
    insertWords: async (rows, handle) => {
      const tx = asTransaction(handle);
      await lockLanguages(tx, rows);
      for (const [index, row] of rows.entries()) {
        if (!(await tx.insert(wordsTable).values({ ...row, tags: normalizeTags(row.tags) }).onConflictDoNothing().returning({ id: wordsTable.id }))[0]) throw new BatchError(index, TAKEN);
      }
    },
    updateWords: (updates, handle) =>
      updateEach(asTransaction(handle), wordsTable, updates, (patch) => (patch.tags === undefined ? patch : { ...patch, tags: normalizeTags(patch.tags) })),
    insertWordSegments: async (items, handle) => {
      const tx = asTransaction(handle);
      const wordIds = await lockedIds(tx, wordsTable, items.map((i) => i.wordId), 'update');
      for (const [index, { wordId, soundIds }] of items.entries()) {
        if (!wordIds.has(wordId)) throw new BatchError(index, NOT_FOUND);
        if (!(await soundsExist(tx, soundIds))) throw new BatchError(index, MISSING);
        await tx.delete(wordSegmentsTable).where(eq(wordSegmentsTable.wordId, wordId));
        await insertSegments(tx, wordId, soundIds);
      }
    },
    registryFacts: async (ids, handle): Promise<BatchRegistryFacts[]> => {
      if (ids.length === 0) return [];
      const tx = asTransaction(handle);
      const wanted = [...new Set(ids)];
      const graphemes = await tx.select().from(graphemesTable).where(inArray(graphemesTable.id, wanted));
      const sounds = graphemes.length === 0 ? [] : await tx.select().from(graphemeSoundsTable).where(inArray(graphemeSoundsTable.graphemeId, graphemes.map((g) => g.id)));
      const phonemes = await tx.select().from(phonemesTable).where(inArray(phonemesTable.id, wanted));
      const words = await tx.select().from(wordsTable).where(inArray(wordsTable.id, wanted));
      const segments = words.length === 0 ? [] : await tx.select().from(wordSegmentsTable).where(inArray(wordSegmentsTable.wordId, words.map((w) => w.id)));
      return [
        ...graphemes.map((g): BatchRegistryFacts => ({ id: g.id, type: 'grapheme', languageCode: g.languageCode, ...graphemeFacts(g, sounds.filter((s) => s.graphemeId === g.id)) })),
        ...phonemes.map((p): BatchRegistryFacts => ({ id: p.id, type: 'phoneme', languageCode: p.languageCode, ...phonemeFacts(p) })),
        ...words.map(
          (w): BatchRegistryFacts => ({
            id: w.id,
            type: 'word',
            languageCode: w.languageCode,
            ...wordFacts(w, segments.filter((s) => s.wordId === w.id).sort(byPosition).map((s) => s.soundId)),
          }),
        ),
      ];
    },
  };
}

/**
 * Locks the referenced rows `FOR SHARE` (ids sorted) inside the caller's transaction and returns the keys
 * (`type:id`) of those that exist. The apps repository calls it before storing a content version's references, so a
 * delete (which locks the row `FOR UPDATE`) and the save cannot both succeed (spec 019 R6a).
 */
export async function lockReferenceTargets(tx: Queries, targets: readonly ReferenceTargetKey[]): Promise<Set<string>> {
  const found = new Set<string>();
  const ids = (type: ReferenceTargetKey['type']): string[] => [...new Set(targets.filter((t) => t.type === type).map((t) => t.id))].sort();
  const wordIds = ids('word');
  const graphemeIds = ids('grapheme');
  const soundIds = ids('sound');
  if (graphemeIds.length > 0) {
    for (const row of await tx.select({ id: graphemesTable.id }).from(graphemesTable).where(inArray(graphemesTable.id, graphemeIds)).orderBy(graphemesTable.id).for('share')) found.add(`grapheme:${row.id}`);
  }
  if (soundIds.length > 0) {
    for (const row of await lockSounds(tx, soundIds, 'share')) found.add(`sound:${row.id}`);
  }
  if (wordIds.length > 0) {
    for (const row of await tx.select({ id: wordsTable.id }).from(wordsTable).where(inArray(wordsTable.id, wordIds)).orderBy(wordsTable.id).for('share')) found.add(`word:${row.id}`);
  }
  return found;
}

/**
 * Loads the base seed; existing rows are left as they are. A seed sound is added only when its grapheme and phoneme
 * are the seed's own rows (a developer may have created the same text or label by hand under another id).
 */
export async function seedPhonics(
  db: Database,
  registry: AssetRegistryWriter<DbTx> = noRegistry<DbTx>(),
  seed: PhonicsSeed = phonicsFixtures(),
): Promise<void> {
  // The rows and their registry rows commit together; the registry is fed from the rows as stored (a row that
  // already existed under a seed id keeps its own text), never from the seed literal.
  await db.transaction(async (tx) => {
    await insertMissing(tx, graphemesTable, seed.graphemes);
    await insertMissing(tx, phonemesTable, seed.phonemes);
    const existing = async (table: typeof graphemesTable | typeof phonemesTable, ids: string[]): Promise<Set<string>> =>
      new Set(ids.length === 0 ? [] : (await tx.select({ id: table.id }).from(table).where(inArray(table.id, ids))).map((r) => r.id));
    const graphemeIds = await existing(graphemesTable, seed.graphemes.map((g) => g.id));
    const phonemeIds = await existing(phonemesTable, seed.phonemes.map((p) => p.id));
    await insertMissing(
      tx,
      graphemeSoundsTable,
      seed.sounds.filter((s) => graphemeIds.has(s.graphemeId) && phonemeIds.has(s.phonemeId)),
    );
    await insertMissing(tx, wordsTable, seed.words);
    await insertMissing(tx, wordSegmentsTable, seed.segments);
    // Idempotent on id, so a second run changes nothing.
    const register = async (id: string, languageCode: string, type: 'grapheme' | 'phoneme' | 'word', facts: RegistryFacts, at: Date): Promise<void> =>
      registry.register(tx, { id, languageCode, type, ...facts, at });
    const rowsOf = async <T extends { id: string }>(table: typeof graphemesTable | typeof phonemesTable | typeof wordsTable, ids: string[]): Promise<T[]> =>
      (ids.length === 0 ? [] : await tx.select().from(table).where(inArray(table.id, ids))) as unknown as T[];
    const graphemes = await rowsOf<GraphemeRecord>(graphemesTable, seed.graphemes.map((g) => g.id));
    const sounds =
      graphemes.length === 0
        ? []
        : await tx.select().from(graphemeSoundsTable).where(inArray(graphemeSoundsTable.graphemeId, graphemes.map((g) => g.id)));
    for (const grapheme of graphemes) {
      await register(grapheme.id, grapheme.languageCode, 'grapheme', graphemeFacts(grapheme, sounds.filter((s) => s.graphemeId === grapheme.id)), grapheme.createdAt);
    }
    for (const phoneme of await rowsOf<PhonemeRecord>(phonemesTable, seed.phonemes.map((p) => p.id))) {
      await register(phoneme.id, phoneme.languageCode, 'phoneme', phonemeFacts(phoneme), phoneme.createdAt);
    }
    const words = await rowsOf<WordRecord>(wordsTable, seed.words.map((w) => w.id));
    const segments =
      words.length === 0 ? [] : await tx.select().from(wordSegmentsTable).where(inArray(wordSegmentsTable.wordId, words.map((w) => w.id)));
    for (const word of words) {
      const ids = segments.filter((segment) => segment.wordId === word.id).sort(byPosition).map((segment) => segment.soundId);
      await register(word.id, word.languageCode, 'word', wordFacts(word, ids), word.createdAt);
    }
  });
}
