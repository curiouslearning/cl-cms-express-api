import type { libraryAssetsTable, sentencesTable, syllablesTable } from './library.schema';

/** A stored registry row (constitution II). */
export type LibraryAssetRecord = typeof libraryAssetsTable.$inferSelect;

/** A stored syllable (constitution II). */
export type SyllableRecord = typeof syllablesTable.$inferSelect;
/** A stored sentence. */
export type SentenceRecord = typeof sentencesTable.$inferSelect;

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
  /** Locks the language, inserts, registers; `taken` leaves nothing behind. */
  insert: (row: R) => Promise<R | Taken | NoLanguage>;
  /** An empty patch returns the row unchanged; any other patch touches the registry row. */
  update: (id: string, patch: TextAssetPatch<R>) => Promise<R | NotFound | Taken>;
  /** Locks the row, refuses when content references it, deletes it and retires its registry row. */
  delete: (id: string) => Promise<R | NotFound | Referenced>;
  /** Rows of a language (the language delete guard). */
  count: (languageCode: string) => Promise<number>;
}

/** List order of text assets: locale-aware text, then id. */
export const byTextThenId = (a: { id: string; text: string }, b: { id: string; text: string }): number =>
  a.text.localeCompare(b.text) || a.id.localeCompare(b.id);

/**
 * Read side of the registry (the write side is the `AssetRegistryWriter` port in `src/shared/data/asset-registry.ts`,
 * used inside the owning repository's transaction). Grows with the library read API (spec 019 T007) and snapshots.
 */
export interface LibraryRepository {
  /** The registry row of an asset, retired or not. */
  findAsset: (id: string) => Promise<LibraryAssetRecord | undefined>;
  /** Every row of a language (retired included), by key. */
  listAssets: (languageCode: string) => Promise<LibraryAssetRecord[]>;
  /** The language library's own syllables (spec 019). */
  syllables: TextAssetRepository<SyllableRecord>;
  /** The language library's own sentences (spec 019). */
  sentences: TextAssetRepository<SentenceRecord>;
}

export const byKey = (a: LibraryAssetRecord, b: LibraryAssetRecord): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
