import { index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

// No foreign keys (spec 008). The row's `id` is the id of the asset's own row (graphemes.id, words.id, ...).

/** One row per library asset, with its stable human key; written in the transaction of the asset's own write. */
export const libraryAssetsTable = pgTable(
  'library_assets',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    /** grapheme | phoneme | syllable | word | sentence (validated in code; plain text so new types need no migration). */
    assetType: text('asset_type').notNull(),
    /** `<language_code>.<asset_type>.<slug>`; assigned at creation and never rewritten. */
    key: text('key').notNull(),
    text: text('text').notNull(),
    contentFingerprint: text('content_fingerprint').notNull(),
    audioFingerprint: text('audio_fingerprint'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    /** Set in the transaction that deletes the asset; the row (and its key) stays. */
    retiredAt: instant('retired_at'),
  },
  (table) => [
    unique('library_assets_language_key_unique').on(table.languageCode, table.key),
    index('library_assets_language_type_idx').on(table.languageCode, table.assetType),
  ],
);

/** A syllable of a language: text and an optional audio file (spec 019; no composition). Its id is its registry id. */
export const syllablesTable = pgTable(
  'syllables',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    text: text('text').notNull(),
    /** Object key `syllables/<id>/audio.<ext>` and the stored content type; both null without audio. */
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    audioFingerprint: text('audio_fingerprint'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('syllables_language_text_unique').on(table.languageCode, table.text)],
);

/** A sentence of a language: text, an optional gloss (translation or meaning) and optional audio (spec 019). */
export const sentencesTable = pgTable(
  'sentences',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    text: text('text').notNull(),
    gloss: text('gloss'),
    /** Object key `sentences/<id>/audio.<ext>` and the stored content type; both null without audio. */
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    audioFingerprint: text('audio_fingerprint'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('sentences_language_text_unique').on(table.languageCode, table.text)],
);
