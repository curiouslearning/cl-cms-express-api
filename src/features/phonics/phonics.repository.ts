import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { BatchRegistryFacts } from './phonics.batch';
import type { graphemeSoundsTable, graphemesTable, phonemesTable, wordSegmentsTable, wordsTable } from './phonics.schema';

/** Stored rows (constitution II). */
export type GraphemeRecord = typeof graphemesTable.$inferSelect;
export type PhonemeRecord = typeof phonemesTable.$inferSelect;
export type SoundRecord = typeof graphemeSoundsTable.$inferSelect;
export type WordRecord = typeof wordsTable.$inferSelect;
export type WordSegmentRecord = typeof wordSegmentsTable.$inferSelect;

/** The whole base seed (or any seed) of the phonics tables. */
export interface PhonicsSeed {
  graphemes: GraphemeRecord[];
  phonemes: PhonemeRecord[];
  sounds: SoundRecord[];
  words: WordRecord[];
  segments: WordSegmentRecord[];
}

export type GraphemePatch = Partial<Pick<GraphemeRecord, 'text' | 'notes' | 'imageKey' | 'imageType' | 'imageFingerprint' | 'imageBytes' | 'updatedAt'>>;
export type PhonemePatch = Partial<Pick<PhonemeRecord, 'label' | 'ipa' | 'updatedAt'>>;
export type SoundPatch = Partial<Pick<SoundRecord, 'phonemeId' | 'sortOrder' | 'audioKey' | 'audioType' | 'audioFingerprint' | 'audioBytes' | 'updatedAt'>>;
export type WordPatch = Partial<Pick<WordRecord, 'text' | 'gloss' | 'tags' | 'audioKey' | 'audioType' | 'audioFingerprint' | 'audioBytes' | 'updatedAt'>>;

/**
 * Write outcomes (research R3): `taken` = a unique key (text, label, grapheme+phoneme) is in use; `missing` = a row
 * the write references is gone; `in-use` = a delete is refused because something references the row; `not-found` =
 * the row itself does not exist.
 */
export type Taken = 'taken';
export type Missing = 'missing';
export type InUse = 'in-use';
export type NotFound = 'not-found';
/** The reference kinds a content can hold (spec 017); the apps feature counts them, deletes ask. */
export interface ReferenceTargetKey {
  type: 'grapheme' | 'word' | 'sound';
  id: string;
}

/**
 * A delete is refused because live content references the row (spec 019 R6a): the count is taken inside the delete's
 * transaction, after the row is locked, so a content save cannot add a reference in between.
 */
export interface Referenced {
  referenced: number;
}
/** A word's tags as stored: an empty list is stored as null. */
export const normalizeTags = (tags: readonly string[] | null | undefined): string[] | null =>
  tags === null || tags === undefined || tags.length === 0 ? null : [...tags];

/** The language of a new grapheme, phoneme or word does not exist (checked atomically with the insert). */
export type NoLanguage = 'no-language';

const byId = (a: { id: string }, b: { id: string }): number => a.id.localeCompare(b.id);

/** List orders shared by every implementation (locale-aware, then id). */
export const byText = (a: GraphemeRecord | WordRecord, b: GraphemeRecord | WordRecord): number =>
  a.text.localeCompare(b.text) || byId(a, b);
export const byLabel = (a: PhonemeRecord, b: PhonemeRecord): number => a.label.localeCompare(b.label) || byId(a, b);
/** A grapheme's sounds: by sortOrder, then creation time, then id. */
export const bySortOrder = (a: SoundRecord, b: SoundRecord): number =>
  a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || byId(a, b);
/** Segments: by word, then position. */
export const byPosition = (a: WordSegmentRecord, b: WordSegmentRecord): number =>
  a.wordId.localeCompare(b.wordId) || a.position - b.position;

/**
 * Data-access port for the phonics tables. Implementations: `phonics.repository.mock.ts` and
 * `phonics.repository.postgres.ts`; both pass `__tests__/phonics.repository.feature`. Every write is atomic with the
 * rows it depends on; outcomes are returned, never thrown.
 */
export interface PhonicsRepository {
  /** A language's graphemes, by text. */
  listGraphemes: (languageCode: string) => Promise<GraphemeRecord[]>;
  findGrapheme: (id: string) => Promise<GraphemeRecord | undefined>;
  findGraphemeByText: (languageCode: string, text: string) => Promise<GraphemeRecord | undefined>;
  insertGrapheme: (row: GraphemeRecord) => Promise<GraphemeRecord | Taken | NoLanguage>;
  /** An empty patch returns the grapheme unchanged. */
  updateGrapheme: (id: string, patch: GraphemePatch) => Promise<GraphemeRecord | NotFound | Taken>;
  /** Deletes the grapheme and its sounds, unless content references either (`referenced`) or a word segment uses a sound. */
  deleteGrapheme: (id: string) => Promise<{ grapheme: GraphemeRecord; sounds: SoundRecord[] } | NotFound | InUse | Referenced>;

  /** A language's phonemes, by label. */
  listPhonemes: (languageCode: string) => Promise<PhonemeRecord[]>;
  findPhoneme: (id: string) => Promise<PhonemeRecord | undefined>;
  findPhonemeByLabel: (languageCode: string, label: string) => Promise<PhonemeRecord | undefined>;
  insertPhoneme: (row: PhonemeRecord) => Promise<PhonemeRecord | Taken | NoLanguage>;
  updatePhoneme: (id: string, patch: PhonemePatch) => Promise<PhonemeRecord | NotFound | Taken>;
  /** Refused while a sound uses the phoneme. */
  deletePhoneme: (id: string) => Promise<PhonemeRecord | NotFound | InUse>;

  /** The sounds of these graphemes, by sortOrder (see `bySortOrder`). */
  listSounds: (graphemeIds: readonly string[]) => Promise<SoundRecord[]>;
  findSound: (id: string) => Promise<SoundRecord | undefined>;
  /** `missing` when the grapheme or the phoneme is gone; `taken` when the pair exists. */
  insertSound: (row: SoundRecord) => Promise<SoundRecord | Taken | Missing>;
  /** `missing` when a new phonemeId is gone; `taken` when the grapheme already has that phoneme. */
  updateSound: (id: string, patch: SoundPatch) => Promise<SoundRecord | NotFound | Taken | Missing>;
  /** Refused while content references the sound or its grapheme (`referenced`) or a word segment uses the sound. */
  deleteSound: (id: string) => Promise<SoundRecord | NotFound | InUse | Referenced>;

  /**
   * The targets whose row exists, in any language, as `type:id` (a sound counts while its grapheme exists too). Read a
   * thousand ids at a time, never one by one: a document can name tens of thousands (Git Issue #57).
   */
  findExisting: (targets: readonly ReferenceTargetKey[]) => Promise<Set<string>>;

  /** A language's words, by text. */
  listWords: (languageCode: string) => Promise<WordRecord[]>;
  findWord: (id: string) => Promise<WordRecord | undefined>;
  findWordByText: (languageCode: string, text: string) => Promise<WordRecord | undefined>;
  /** The segments of these words, by word then position. */
  listSegments: (wordIds: readonly string[]) => Promise<WordSegmentRecord[]>;
  /** Stores the word with `soundIds` as its segments (positions 0…n-1); `missing` when a sound is gone. */
  insertWord: (row: WordRecord, soundIds: readonly string[]) => Promise<WordRecord | Taken | Missing | NoLanguage>;
  /** `soundIds`, when given, replace every segment. Checks in order: not-found, missing, taken. */
  updateWord: (id: string, patch: WordPatch, soundIds?: readonly string[]) => Promise<WordRecord | NotFound | Taken | Missing>;
  /** Deletes the word and its segments, unless content references it (`referenced`). */
  deleteWord: (id: string) => Promise<WordRecord | NotFound | Referenced>;

  /** Graphemes + phonemes + words of a language (the language delete guard). */
  countByLanguage: (languageCode: string) => Promise<number>;

  // ---- Batch writes (spec 021, T024; research R18). Each writes only its own table: never a registry row, never
  // another table, never another model. Each takes the unit's handle (`UnitOfWork.run`) as its last argument, so the
  // caller's transaction owns the commit; on the first item that cannot be written it throws `BatchError { index,
  // reason }` and the unit undoes the rest. Uniqueness, existence of referenced rows and the language are checked
  // as in the single-row methods above.
  insertPhonemes: (rows: readonly PhonemeRecord[], unit: UnitHandle) => Promise<void>;
  updatePhonemes: (updates: readonly { id: string; patch: PhonemePatch }[], unit: UnitHandle) => Promise<void>;
  insertGraphemes: (rows: readonly GraphemeRecord[], unit: UnitHandle) => Promise<void>;
  updateGraphemes: (updates: readonly { id: string; patch: GraphemePatch }[], unit: UnitHandle) => Promise<void>;
  /** `missing` when the grapheme or the phoneme is gone; `taken` when the pair exists. */
  insertGraphemeSounds: (rows: readonly SoundRecord[], unit: UnitHandle) => Promise<void>;
  /** A sound's audio, as a person accepts a media draft (Git Issue #83); `not-found` when the sound is gone. */
  updateGraphemeSounds: (updates: readonly { id: string; patch: Pick<SoundPatch, 'audioKey' | 'audioType' | 'audioFingerprint' | 'audioBytes' | 'updatedAt'> }[], unit: UnitHandle) => Promise<void>;
  /** Locks these rows `FOR UPDATE` in the unit (ids sorted; rows that do not exist are skipped) so REST writes to them wait until the unit ends. The mock holds no row locks: the unit's language lock serialises there. */
  lockAssets: (kind: 'phoneme' | 'grapheme' | 'word', ids: readonly string[], unit: UnitHandle) => Promise<void>;
  /** The sortOrder the next new sound of each grapheme takes: highest existing + 1 (gaps allowed), 0 for none. Reads the unit's view; only graphemes with sounds are in the map. */
  nextSoundOrders: (graphemeIds: readonly string[], unit: UnitHandle) => Promise<Map<string, number>>;
  /** The word rows only; the segments are `insertWordSegments`. */
  insertWords: (rows: readonly WordRecord[], unit: UnitHandle) => Promise<void>;
  updateWords: (updates: readonly { id: string; patch: WordPatch }[], unit: UnitHandle) => Promise<void>;
  /** Sets the segments of each word (positions 0..n-1), replacing the ones it has; `missing` when a sound is gone, `not-found` when the word is. */
  insertWordSegments: (items: readonly { wordId: string; soundIds: readonly string[] }[], unit: UnitHandle) => Promise<void>;
  /** The registry facts of these assets as the unit sees them (reads only; the unit's own uncommitted rows included). */
  registryFacts: (ids: readonly string[], unit: UnitHandle) => Promise<BatchRegistryFacts[]>;
}
