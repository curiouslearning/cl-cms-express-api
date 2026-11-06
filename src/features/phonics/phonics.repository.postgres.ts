import { and, count, eq, inArray } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { insertMissing, isUniqueViolation, single } from '@/shared/db/rows';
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
  type PhonemeRecord,
  type PhonicsRepository,
  type PhonicsSeed,
  type SoundRecord,
  type Taken,
  type WordRecord,
} from './phonics.repository';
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

export interface PostgresPhonicsOptions {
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
  { lockLanguage = () => Promise.resolve(true) }: PostgresPhonicsOptions = {},
): PhonicsRepository {
  const findGrapheme = async (id: string) => (await db.select().from(graphemesTable).where(eq(graphemesTable.id, id)))[0];
  const findPhoneme = async (id: string) => (await db.select().from(phonemesTable).where(eq(phonemesTable.id, id)))[0];
  const findSound = async (id: string) =>
    (await db.select().from(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id)))[0];

  const findWord = async (id: string) => (await db.select().from(wordsTable).where(eq(wordsTable.id, id)))[0];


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
        return (await tx.insert(graphemesTable).values(row).onConflictDoNothing().returning())[0] ?? TAKEN;
      }),
    updateGrapheme: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findGrapheme(id)) ?? NOT_FOUND)
        : orTaken(async () => (await db.update(graphemesTable).set(patch).where(eq(graphemesTable.id, id)).returning())[0] ?? NOT_FOUND),
    deleteGrapheme: (id) =>
      db.transaction(async (tx): Promise<{ grapheme: GraphemeRecord; sounds: SoundRecord[] } | NotFound | InUse> => {
        const grapheme = await lockGrapheme(tx, id, 'update');
        if (!grapheme) return NOT_FOUND;
        // New sounds of this grapheme wait for the grapheme lock, so these are all of them.
        const sounds = await tx
          .select()
          .from(graphemeSoundsTable)
          .where(eq(graphemeSoundsTable.graphemeId, id))
          .orderBy(graphemeSoundsTable.id)
          .for('update');
        if (await segmentUses(tx, sounds.map((sound) => sound.id))) return IN_USE;
        await tx.delete(graphemeSoundsTable).where(eq(graphemeSoundsTable.graphemeId, id));
        await tx.delete(graphemesTable).where(eq(graphemesTable.id, id));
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
        return (await tx.insert(phonemesTable).values(row).onConflictDoNothing().returning())[0] ?? TAKEN;
      }),
    updatePhoneme: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findPhoneme(id)) ?? NOT_FOUND)
        : orTaken(async () => (await db.update(phonemesTable).set(patch).where(eq(phonemesTable.id, id)).returning())[0] ?? NOT_FOUND),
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
        return phoneme;
      }),

    listSounds: async (graphemeIds) =>
      graphemeIds.length === 0
        ? []
        : (await db.select().from(graphemeSoundsTable).where(inArray(graphemeSoundsTable.graphemeId, [...graphemeIds]))).sort(
            bySortOrder,
          ),
    findSound,
    insertSound: (row) =>
      db.transaction(async (tx): Promise<SoundRecord | Taken | Missing> => {
        if (!(await lockGrapheme(tx, row.graphemeId, 'share')) || !(await lockPhoneme(tx, row.phonemeId, 'share'))) {
          return MISSING;
        }
        return (await tx.insert(graphemeSoundsTable).values(row).onConflictDoNothing().returning())[0] ?? TAKEN;
      }),
    updateSound: async (id, patch) =>
      Object.keys(patch).length === 0
        ? ((await findSound(id)) ?? NOT_FOUND)
        : orTaken(() =>
            db.transaction(async (tx): Promise<SoundRecord | NotFound | Missing> => {
              if ((await lockSounds(tx, [id], 'update')).length === 0) return NOT_FOUND;
              if (patch.phonemeId !== undefined && !(await lockPhoneme(tx, patch.phonemeId, 'share'))) return MISSING;
              return single(
                await tx.update(graphemeSoundsTable).set(patch).where(eq(graphemeSoundsTable.id, id)).returning(),
                'sound',
              );
            }),
          ),
    deleteSound: (id) =>
      db.transaction(async (tx): Promise<SoundRecord | NotFound | InUse> => {
        const [sound] = await lockSounds(tx, [id], 'update');
        if (!sound) return NOT_FOUND;
        if (await segmentUses(tx, [id])) return IN_USE;
        await tx.delete(graphemeSoundsTable).where(eq(graphemeSoundsTable.id, id));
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
          return word;
        }),
      ),
    deleteWord: (id) =>
      db.transaction(async (tx): Promise<WordRecord | NotFound> => {
        const [word] = await tx.delete(wordsTable).where(eq(wordsTable.id, id)).returning();
        if (!word) return NOT_FOUND;
        await tx.delete(wordSegmentsTable).where(eq(wordSegmentsTable.wordId, id));
        return word;
      }),

    countByLanguage: (languageCode) => countPhonicsRows(db, languageCode),
  };
}

/**
 * Loads the base seed; existing rows are left as they are. A seed sound is added only when its grapheme and phoneme
 * are the seed's own rows (a developer may have created the same text or label by hand under another id).
 */
export async function seedPhonics(db: Database, seed: PhonicsSeed = phonicsFixtures()): Promise<void> {
  await insertMissing(db, graphemesTable, seed.graphemes);
  await insertMissing(db, phonemesTable, seed.phonemes);
  const existing = async (table: typeof graphemesTable | typeof phonemesTable, ids: string[]): Promise<Set<string>> =>
    new Set(ids.length === 0 ? [] : (await db.select({ id: table.id }).from(table).where(inArray(table.id, ids))).map((r) => r.id));
  const graphemeIds = await existing(graphemesTable, seed.graphemes.map((g) => g.id));
  const phonemeIds = await existing(phonemesTable, seed.phonemes.map((p) => p.id));
  await insertMissing(
    db,
    graphemeSoundsTable,
    seed.sounds.filter((s) => graphemeIds.has(s.graphemeId) && phonemeIds.has(s.phonemeId)),
  );
  await insertMissing(db, wordsTable, seed.words);
  await insertMissing(db, wordSegmentsTable, seed.segments);
}
