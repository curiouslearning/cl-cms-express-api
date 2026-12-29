import { sql } from 'drizzle-orm';
import { index, integer, json, pgTable, primaryKey, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

// No foreign keys (spec 008). The row's `id` is the id of the asset's own row (graphemes.id, words.id, ...).

/** One row per library asset, with its stable human key; written in the transaction of the asset's own write. */
export const libraryAssetsTable = pgTable(
  'library_assets',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    /** grapheme | phoneme | syllable | word | sentence | ui_text (validated in code; plain text so new types need no migration). */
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
    /** Object key of the served version's file (`syllables/<id>/audio/<version id>.<ext>`, #39) and its content type; both null without audio. */
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    audioFingerprint: text('audio_fingerprint'),
    /** Bytes of the stored audio (CLT-130), written with `audio_key`; null without one, or for one stored before sizes were kept. */
    audioBytes: integer('audio_bytes'),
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
    /** Object key of the served version's file (`sentences/<id>/audio/<version id>.<ext>`, #39) and its content type; both null without audio. */
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    audioFingerprint: text('audio_fingerprint'),
    /** Bytes of the stored audio (CLT-130), written with `audio_key`; null without one, or for one stored before sizes were kept. */
    audioBytes: integer('audio_bytes'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('sentences_language_text_unique').on(table.languageCode, table.text)],
);

/**
 * A UI text of the parent app (Git Issue #43): one row per app key and language. English is the source; a translation
 * records the English it was made from. Its id is its registry id.
 */
export const uiTextsTable = pgTable(
  'ui_texts',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    /** The app's key, e.g. `common.tryAgain`; unique per language. */
    uiKey: text('ui_key').notNull(),
    /** Kept exactly as written: spaces at the start or end are part of it. */
    text: text('text').notNull(),
    /** The source's order (its imported file's order); null for a translation, which follows the source. */
    position: integer('position'),
    /** A translation: the source text it was made from (out of date once the source differs); null for the source. */
    sourceText: text('source_text'),
    /** A translation's approval: when, and the approving user's email; both null while it is a draft. */
    approvedAt: instant('approved_at'),
    approvedBy: text('approved_by'),
    /** Object key `ui-texts/<id>/audio.<ext>` and the stored content type; both null without audio. */
    audioKey: text('audio_key'),
    audioType: text('audio_type'),
    audioFingerprint: text('audio_fingerprint'),
    /** Bytes of the stored audio, written with `audio_key`; null without one. */
    audioBytes: integer('audio_bytes'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [unique('ui_texts_language_key_unique').on(table.languageCode, table.uiKey)],
);

/** One snapshot of a language's library (spec 019): immutable, id `<language>-<YYYY-MM-DD>.<n>`. */
export const librarySnapshotsTable = pgTable(
  'library_snapshots',
  {
    id: text('id').primaryKey(),
    languageCode: text('language_code').notNull(),
    /** The UTC day of the injected clock, `YYYY-MM-DD`. */
    day: text('day').notNull(),
    /** 1-based per language and day. */
    n: integer('n').notNull(),
    /** SHA-256 over the items' sorted (asset id, content fingerprint, audio fingerprint). */
    digest: text('digest').notNull(),
    assetCount: integer('asset_count').notNull(),
    createdAt: instant('created_at').notNull(),
    /** The creator's email. */
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    unique('library_snapshots_language_day_n_unique').on(table.languageCode, table.day, table.n),
  ],
);

/** A copy of one registry row at the moment of a snapshot; a deleted asset stays readable here. */
export const librarySnapshotItemsTable = pgTable(
  'library_snapshot_items',
  {
    snapshotId: text('snapshot_id').notNull(),
    assetId: text('asset_id').notNull(),
    assetType: text('asset_type').notNull(),
    key: text('key').notNull(),
    text: text('text').notNull(),
    contentFingerprint: text('content_fingerprint').notNull(),
    audioFingerprint: text('audio_fingerprint'),
  },
  (table) => [primaryKey({ columns: [table.snapshotId, table.assetId] }), index('library_snapshot_items_asset_idx').on(table.assetId)],
);

/** A media draft's state (Git Issue #83): only a `pending` one waits for review; the others are history. */
export type MediaDraftStatus = 'pending' | 'superseded' | 'discarded' | 'accepted';

/**
 * A picture or recording a token wrote (Git Issue #83): never the asset's file until an editor signed in with a session
 * accepts it. Its own table, so the previous image (which never reads it) serves exactly what it served before.
 */
export const libraryMediaDraftsTable = pgTable(
  'library_media_drafts',
  {
    id: text('id').primaryKey(),
    /** The library asset's id (graphemes.id, words.id, syllables.id, sentences.id). */
    assetId: text('asset_id').notNull(),
    /** grapheme | word | syllable | sentence. */
    assetType: text('asset_type').notNull(),
    /** image | audio. */
    field: text('field').notNull(),
    /** The sound that holds a grapheme's recording; null otherwise. */
    soundId: text('sound_id'),
    /** `<asset>:<field>` or `<asset>:audio:<sound>`: one pending draft per slot. */
    slot: text('slot').notNull(),
    languageCode: text('language_code').notNull(),
    /** The draft's file, under its asset's prefix (`…/drafts/<id>.<ext>`); no public route serves it. */
    objectKey: text('object_key').notNull(),
    contentType: text('content_type').notNull(),
    fingerprint: text('fingerprint').notNull(),
    bytes: integer('bytes').notNull(),
    status: text('status').$type<MediaDraftStatus>().notNull(),
    createdAt: instant('created_at').notNull(),
    /** Email of the token's owner. */
    createdBy: text('created_by').notNull(),
    /** Email of the editor who accepted or discarded it, and when; null otherwise. */
    reviewedBy: text('reviewed_by'),
    reviewedAt: instant('reviewed_at'),
    /** What the sender wrote about a recording (Git Issue #39); its version takes it over. */
    note: text('note'),
    /** Insertion order: the newest is the highest. */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [
    // At most one pending draft per asset, field and sound; a newer one supersedes it in the same write.
    uniqueIndex('library_media_drafts_one_pending').on(table.slot).where(sql`${table.status} = 'pending'`),
    index('library_media_drafts_asset_idx').on(table.assetId, table.seq),
  ],
);

/**
 * One recording that was served (Git Issue #39): a numbered version of a word's, syllable's or sentence's audio, or of a
 * grapheme's sound's. Rows and files are never deleted, not even with their asset. The asset's own row says which file is
 * served, so the previous image, which never reads this table, serves what it served before.
 */
export const libraryAudioVersionsTable = pgTable(
  'library_audio_versions',
  {
    id: text('id').primaryKey(),
    /** The library asset's id (graphemes.id, words.id, syllables.id, sentences.id). */
    assetId: text('asset_id').notNull(),
    /** grapheme | word | syllable | sentence. */
    assetType: text('asset_type').notNull(),
    /** The grapheme's sound the recording is of; null otherwise. */
    soundId: text('sound_id'),
    /** `<asset>:audio` or `<asset>:audio:<sound>`, as a media draft's. */
    slot: text('slot').notNull(),
    languageCode: text('language_code').notNull(),
    /** 1-based per slot; never reused. */
    version: integer('version').notNull(),
    /** The version's own file, never overwritten (a recording stored before versions keeps `…/audio.<ext>`). */
    objectKey: text('object_key').notNull(),
    contentType: text('content_type').notNull(),
    fingerprint: text('fingerprint').notNull(),
    /** Null for a file stored before sizes were kept. */
    bytes: integer('bytes'),
    note: text('note'),
    /** When it was uploaded and by whom (email); null for a recording found without a version. */
    uploadedAt: instant('uploaded_at'),
    uploadedBy: text('uploaded_by'),
    /** When the version was recorded. */
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    unique('library_audio_versions_slot_version_unique').on(table.slot, table.version),
    unique('library_audio_versions_slot_fingerprint_unique').on(table.slot, table.fingerprint),
    index('library_audio_versions_asset_idx').on(table.assetId),
  ],
);

/** The four review states of an asset or a recording (Git Issue #40, R-61); `notReviewed` until one is set. */
export const REVIEW_STATES = ['notReviewed', 'aiChecked', 'nativeReviewed', 'problemFound'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** How an entry was written: by a signed-in person, or with a bearer token. */
export type ReviewCredential = 'session' | 'bearer';

/**
 * One entry in the review history of an asset, or of one of its recording versions (Git Issue #40): a state, a comment, or
 * both. Rows are only added, and go with their language. The state is the newest entry that has one; with none it is Not
 * reviewed. Nothing that is served or published reads this table.
 */
export const libraryReviewsTable = pgTable(
  'library_reviews',
  {
    id: text('id').primaryKey(),
    /** The library asset's id (graphemes.id, phonemes.id, words.id, syllables.id, sentences.id). */
    assetId: text('asset_id').notNull(),
    languageCode: text('language_code').notNull(),
    /** The recording version the entry is about (library_audio_versions.id); null for the asset itself. */
    audioVersionId: text('audio_version_id'),
    /** Null for a comment that changes no state. */
    state: text('state').$type<ReviewState>(),
    comment: text('comment'),
    /** The marker of the asset's content at the time (`contentMarkerOf`, not the registry's fingerprint), to tell whether it changed since; null for a recording, whose file never does. */
    contentFingerprint: text('content_fingerprint'),
    /** session: a signed-in person. bearer: a token (MCP or REST). */
    via: text('via').$type<ReviewCredential>().notNull(),
    createdAt: instant('created_at').notNull(),
    /** Email; a token's owner. */
    createdBy: text('created_by').notNull(),
    /** Insertion order: the newest is the highest. */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [index('library_reviews_asset_idx').on(table.assetId, table.seq), index('library_reviews_language_idx').on(table.languageCode)],
);

/**
 * What a grapheme's audio fingerprint was made of (Git Issue #39): the recording of each of its sounds. A snapshot keeps
 * only the fingerprint, a hash that cannot be read back; this leads from it to the versions.
 */
export const libraryGraphemeAudioTable = pgTable('library_grapheme_audio', {
  /** `library_assets.audio_fingerprint` of the grapheme. */
  fingerprint: text('fingerprint').primaryKey(),
  graphemeId: text('grapheme_id').notNull(),
  languageCode: text('language_code').notNull(),
  /** Its sounds that had a recording, with the recording's fingerprint. */
  sounds: json('sounds').$type<{ soundId: string; fingerprint: string }[]>().notNull(),
});
