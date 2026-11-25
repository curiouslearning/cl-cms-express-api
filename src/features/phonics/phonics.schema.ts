import { index, integer, json, pgTable, primaryKey, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

// No foreign keys (spec 008): the phonics service enforces every reference, and the repository makes each write
// atomic with the rows it depends on (research R3). Unique keys are case-sensitive ("A" and "a" may coexist).

/** Written units of a language ("c", "sh", "ane"), with an optional image. */
export const graphemesTable = pgTable(
  'graphemes',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    text: text('text').notNull(),
    notes: text('notes').notNull().default(''),
    imageKey: text('image_key'),
    imageType: text('image_type'),
    /** Fingerprint of the stored image (spec 019), written with `image_key`. */
    imageFingerprint: text('image_fingerprint'),
    /** Bytes of the stored image (CLT-130), written with `image_key`; null without one, or for one stored before sizes were kept. */
    imageBytes: integer('image_bytes'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('graphemes_language_text_unique').on(table.languageCode, table.text)],
);

/** Sounds of a language; `ipa` is optional. */
export const phonemesTable = pgTable(
  'phonemes',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    label: text('label').notNull(),
    ipa: text('ipa'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('phonemes_language_label_unique').on(table.languageCode, table.label)],
);

/** Grapheme–phoneme correspondences ("sounds"); each holds an optional audio recording. */
export const graphemeSoundsTable = pgTable(
  'grapheme_sounds',
  {
    id: text('id').primaryKey(),
    graphemeId: text('grapheme_id').notNull(),
    phonemeId: text('phoneme_id').notNull(),
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    /** Fingerprint of the stored audio (spec 019), written with `audio_key`. */
    audioFingerprint: text('audio_fingerprint'),
    /** Bytes of the stored audio (CLT-130), written with `audio_key`; null without one, or for one stored before sizes were kept. */
    audioBytes: integer('audio_bytes'),
    sortOrder: integer('sort_order').notNull(),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    unique('grapheme_sounds_grapheme_phoneme_unique').on(table.graphemeId, table.phonemeId),
    // A phoneme cannot be deleted while a sound uses it.
    index('grapheme_sounds_phoneme_id_idx').on(table.phonemeId),
  ],
);

/** Words of a language, with optional audio. */
export const wordsTable = pgTable(
  'words',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    text: text('text').notNull(),
    /** Meaning of the word (trimmed, at most 500 characters). */
    gloss: text('gloss'),
    /** Free-form labels; the service stores null for an empty list. */
    tags: json('tags').$type<string[]>(),
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    /** Fingerprint of the stored audio (spec 019), written with `audio_key`. */
    audioFingerprint: text('audio_fingerprint'),
    /** Bytes of the stored audio (CLT-130), written with `audio_key`; null without one, or for one stored before sizes were kept. */
    audioBytes: integer('audio_bytes'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('words_language_text_unique').on(table.languageCode, table.text)],
);

/** A word's ordered sounds (positions 0…n-1). */
export const wordSegmentsTable = pgTable(
  'word_segments',
  {
    wordId: text('word_id').notNull(),
    position: integer('position').notNull(),
    soundId: text('sound_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.wordId, table.position] }),
    // A sound cannot be deleted while a word uses it.
    index('word_segments_sound_id_idx').on(table.soundId),
  ],
);
