import type { AssetType, SoundAudio } from '@/shared/data/asset-registry';
import { compareText } from '@/shared/data/collation';
import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { libraryAssetsTable, librarySnapshotItemsTable, librarySnapshotsTable, sentencesTable, syllablesTable, uiTextsTable } from './library.schema';

/** A stored registry row (constitution II). */
export type LibraryAssetRecord = typeof libraryAssetsTable.$inferSelect;

/** A stored syllable (constitution II). */
export type SyllableRecord = typeof syllablesTable.$inferSelect;
/** A stored sentence. */
export type SentenceRecord = typeof sentencesTable.$inferSelect;
/** A stored UI text (Git Issue #43). */
export type UiTextRecord = typeof uiTextsTable.$inferSelect;

/** A stored snapshot and one of its items (constitution II). */
export type SnapshotRecord = typeof librarySnapshotsTable.$inferSelect;
export type SnapshotItemRecord = typeof librarySnapshotItemsTable.$inferSelect;

/** The result of `create`: the snapshot with its items, and whether the library was identical to the latest one. */
export interface SnapshotCreated {
  snapshot: SnapshotRecord;
  items: SnapshotItemRecord[];
  unchanged: boolean;
}

/** The live registry rows of a language at one moment, for a snapshot kept later (Git Issue #58). */
export interface SnapshotDraft {
  languageCode: string;
  rows: LibraryAssetRecord[];
  at: Date;
  createdBy: string;
}

/**
 * Snapshots (spec 019, research R8): immutable, no update or delete method. `create` is one transaction over the
 * language's live registry rows (serialised per language by an advisory lock on Postgres, the keyed lock on the mock).
 */
export interface SnapshotRepository {
  /**
   * Reads the live registry rows, returns the latest snapshot when nothing differs, otherwise stores a new one.
   * `now` is read inside the transaction, after the language's lock, so the day and the order of two creates agree; the
   * day is never earlier than the day of the language's latest snapshot.
   */
  create: (languageCode: string, now: () => Date, createdBy: string) => Promise<SnapshotCreated | NoLanguage>;
  /** Reads what a snapshot would hold and stores nothing. */
  capture: (languageCode: string, now: () => Date, createdBy: string) => Promise<SnapshotDraft>;
  /**
   * Stores a captured draft as `create` does, inside the caller's unit (`UnitOfWork.run`): it is there only once the unit
   * commits. A failure here undoes this snapshot alone, so the caller may go on with its unit.
   */
  keep: (draft: SnapshotDraft, unit: UnitHandle) => Promise<SnapshotCreated | NoLanguage>;
  /** The snapshot of a language's newest library (`newestFirst`). */
  latest: (languageCode: string) => Promise<SnapshotRecord | undefined>;
  /** Newest first. */
  list: (languageCode: string, limit: number, offset: number) => Promise<{ items: SnapshotRecord[]; total: number }>;
  /** A snapshot with its items, by type then key. */
  get: (id: string) => Promise<{ snapshot: SnapshotRecord; items: SnapshotItemRecord[] } | undefined>;
  /** Per snapshot, its item count by asset type (for lists, which carry no items). */
  counts: (snapshotIds: readonly string[]) => Promise<Map<string, Record<string, number>>>;
  /** Snapshots of a language (the language delete guard). */
  count: (languageCode: string) => Promise<number>;
}

/** Write outcomes (returned, never thrown): the text is in use in the language, the language is gone, the row is gone. */
export type Taken = 'taken';
export type NoLanguage = 'no-language';
export type NotFound = 'not-found';
/** A delete is refused because live content references the asset (counted inside the delete's transaction, R6a). */
export interface Referenced {
  referenced: number;
}

/** What a text asset's update may change; the language and creation time are immutable. */
export type TextAssetPatch<R> = Partial<Omit<R, 'id' | 'languageCode' | 'createdAt'>>;

/**
 * Data-access port for a text asset (syllable, and later sentence): every write is atomic with its registry row
 * (`AssetRegistryWriter`, called inside the same transaction) and with the language check. Mock and Postgres pass one
 * contract (`library.repository.feature`).
 */
export interface TextAssetRepository<R extends { id: string; languageCode: string; text: string }> {
  /** A language's rows, by text (locale-aware, then id). */
  list: (languageCode: string) => Promise<R[]>;
  find: (id: string) => Promise<R | undefined>;
  /** Which of the ids have a row, in any language; read a thousand at a time, never one by one (Git Issue #57). */
  findExisting: (ids: readonly string[]) => Promise<Set<string>>;
  /** Locks the language, inserts, registers; `taken` leaves nothing behind. */
  insert: (row: R) => Promise<R | Taken | NoLanguage>;
  /** An empty patch returns the row unchanged; any other patch touches the registry row. */
  update: (id: string, patch: TextAssetPatch<R>) => Promise<R | NotFound | Taken>;
  /** Locks the row, refuses when content references it, deletes it and retires its registry row. */
  delete: (id: string) => Promise<R | NotFound | Referenced>;
  /** Rows of a language (the language delete guard). */
  count: (languageCode: string) => Promise<number>;
  /**
   * Batch writes (spec 021, T024; research R18): this kind's own table only, never a registry row. They take the
   * unit's handle (`UnitOfWork.run`) as the last argument and throw `BatchError { index, reason }` at the first item
   * that cannot be written (`taken`, `no-language`, `not-found`); the unit undoes the rest. They return the rows as
   * stored, so the caller can derive the registry facts.
   */
  insertMany: (rows: readonly R[], unit: UnitHandle) => Promise<R[]>;
  updateMany: (updates: readonly { id: string; patch: TextAssetPatch<R> }[], unit: UnitHandle) => Promise<R[]>;
  /** Locks the rows with these ids `FOR UPDATE` until the unit ends (rows that do not exist are skipped). The mock holds no row locks: the unit's language lock serialises there. */
  lockMany: (ids: readonly string[], unit: UnitHandle) => Promise<void>;
  /** The rows with these ids as the unit sees them (reads only; the unit's own uncommitted rows included). */
  findMany: (ids: readonly string[], unit: UnitHandle) => Promise<R[]>;
}

/**
 * UI text (Git Issue #43): a text asset unique by its app key rather than its text, listed in the source's order, with
 * one extra read.
 */
export interface UiTextRepository extends TextAssetRepository<UiTextRecord> {
  /** Every row with this app key, in any language (the source and its translations). */
  withKey: (uiKey: string) => Promise<UiTextRecord[]>;
}

/** List order of text assets: locale-aware text, then id. */
export const byTextThenId = (a: { id: string; text: string }, b: { id: string; text: string }): number =>
  compareText(a.text, b.text) || compareText(a.id, b.id);

/**
 * Read side of the registry (the write side is the `AssetRegistryWriter` port in `src/shared/data/asset-registry.ts`,
 * used inside the owning repository's transaction). Grows with the library read API (spec 019 T007) and snapshots.
 */
export interface LibraryRepository {
  /** The registry row of an asset, retired or not. */
  findAsset: (id: string) => Promise<LibraryAssetRecord | undefined>;
  /** The live registry row with this key (keys start with the language code, so they are unique); retired rows are not found. */
  findAssetByKey: (key: string) => Promise<LibraryAssetRecord | undefined>;
  /** What a grapheme's audio fingerprint was made of (Git Issue #39); undefined when it was never stored. */
  soundAudioOf: (audioFingerprint: string) => Promise<SoundAudio[] | undefined>;
  /** How many of these sets a language has: with any, it cannot be deleted (R-60). */
  countSoundAudio: (languageCode: string) => Promise<number>;
  /** The live graphemes with audio whose fingerprint `soundAudioOf` does not know: a release from before versions wrote it. */
  graphemesWithoutSoundAudio: (languageCode: string) => Promise<string[]>;
  /** Every row of a language (retired included), by key. */
  listAssets: (languageCode: string) => Promise<LibraryAssetRecord[]>;
  /**
   * Live registry rows (`retired_at` empty) per language and asset type, in ONE grouped query, for the types of the
   * completeness counts only (grapheme, phoneme, word, sentence: never syllables); a language or a type with none is absent. `languageCodes` limits it to those languages (spec 020).
   */
  countLive: (languageCodes?: readonly string[]) => Promise<Map<string, Partial<Record<AssetType, number>>>>;
  /** The language library's own syllables (spec 019). */
  syllables: TextAssetRepository<SyllableRecord>;
  /** The language library's own sentences (spec 019). */
  sentences: TextAssetRepository<SentenceRecord>;
  /** The parent app's UI text (Git Issue #43). */
  uiTexts: UiTextRepository;
  /** The language's immutable snapshots (spec 019). */
  snapshots: SnapshotRepository;
}

export const byKey = (a: LibraryAssetRecord, b: LibraryAssetRecord): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** UI text order: the source's position (rows without one last), then the app key, then id. */
export const byPositionThenKey = (a: UiTextRecord, b: UiTextRecord): number =>
  (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || byCodeUnits(a.uiKey, b.uiKey) || byCodeUnits(a.id, b.id);

/** Snapshot items by type, then key (code units). */
export const byTypeThenKey = (a: { assetType: string; key: string }, b: { assetType: string; key: string }): number =>
  byCodeUnits(a.assetType, b.assetType) || byCodeUnits(a.key, b.key);

/** Highest number first: the order snapshots were stored in. */
export const highestFirst = (a: SnapshotRecord, b: SnapshotRecord): number => byCodeUnits(b.day, a.day) || b.n - a.n;

/**
 * Newest library first: when it was read, then the highest number. A Publish stores what it read earlier (`keep`), so its
 * snapshot may have a higher number than one of a newer library (Git Issue #58).
 */
export const newestFirst = (a: SnapshotRecord, b: SnapshotRecord): number => b.createdAt.getTime() - a.createdAt.getTime() || highestFirst(a, b);
