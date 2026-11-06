// The language library (spec 019, CLT-121): the asset registry with stable keys, syllables, sentences, the unified
// read API and snapshots.
import type { Router } from 'express';
import { createLibraryReadService } from './library.read.service';
import type { LibraryRepository } from './library.repository';
import { createLibraryRouter } from './library.routes';
import type { AssetSource } from './library.source';
export { libraryAssetsTable } from './library.schema';
export {
  createMockRegistry,
  createPostgresLibraryRepository,
  createPostgresRegistryWriter,
  type MockRegistry,
} from './library.registry';
export type { LibraryAssetRecord, LibraryRepository } from './library.repository';
export { baseKeyOf, slugOf } from './library.keys';
export type { AssetSource, SourceItem } from './library.source';
export type { LibraryAssetSummary, LibraryPage, LibrarySummary } from './library.types';

export interface LibraryModuleDeps {
  /** The registry, read side (`repos.library`). */
  repository: LibraryRepository;
  /** Who owns each asset type; phonics supplies graphemes, phonemes and words (wired in src/app.ts). */
  sources: readonly AssetSource[];
}

export interface LibraryModule {
  /** Mounted at /api/library. */
  library: Router;
}

/** Composition root for the library feature. */
export function libraryModule({ repository, sources }: LibraryModuleDeps): LibraryModule {
  const read = createLibraryReadService({ registry: repository, sources });
  return { library: createLibraryRouter(read) };
}
