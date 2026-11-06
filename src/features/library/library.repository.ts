import type { libraryAssetsTable } from './library.schema';

/** A stored registry row (constitution II). */
export type LibraryAssetRecord = typeof libraryAssetsTable.$inferSelect;

/**
 * Read side of the registry (the write side is the `AssetRegistryWriter` port in `src/shared/data/asset-registry.ts`,
 * used inside the owning repository's transaction). Grows with the library read API (spec 019 T007) and snapshots.
 */
export interface LibraryRepository {
  /** The registry row of an asset, retired or not. */
  findAsset: (id: string) => Promise<LibraryAssetRecord | undefined>;
  /** Every row of a language (retired included), by key. */
  listAssets: (languageCode: string) => Promise<LibraryAssetRecord[]>;
}

export const byKey = (a: LibraryAssetRecord, b: LibraryAssetRecord): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
