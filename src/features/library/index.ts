// The language library (spec 019, CLT-121): the asset registry with stable keys, syllables, sentences, the unified
// read API and snapshots.
import type { Router } from 'express';
import { createLibraryReadService } from './library.read.service';
import { createLibraryRouter } from './library.routes';
import { createSyllablesService, type LibraryServiceDeps } from './library.service';
import { createSyllablesRouter } from './library.syllables.routes';
import { libraryOwnSources } from './library.sources';
import type { AssetSource } from './library.source';
export { libraryAssetsTable, syllablesTable } from './library.schema';
export {
  createMockRegistry,
  createPostgresLibraryRepository,
  createPostgresRegistryWriter,
  countLibraryRows,
  type MockRegistry,
} from './library.registry';
export type { LibraryAssetRecord, LibraryRepository, SyllableRecord } from './library.repository';
export { baseKeyOf, slugOf } from './library.keys';
export { seedLibrary } from './library.seed';
export type { AssetSource, SourceItem } from './library.source';
export type { LibraryAssetSummary, LibraryPage, LibrarySummary } from './library.types';

export interface LibraryModuleDeps extends LibraryServiceDeps {
  /** The other features' assets; phonics supplies graphemes, phonemes and words (wired in src/app.ts). */
  sources: readonly AssetSource[];
}

export interface LibraryModule {
  /** Mounted at /api/library. */
  library: Router;
  /** Mounted at /api/syllables. */
  syllables: Router;
  /** Rows the library owns in a language, for the languages feature's delete guard. */
  countForLanguage: (languageCode: string) => Promise<number>;
}

/** Composition root for the library feature. */
export function libraryModule({ sources, ...deps }: LibraryModuleDeps): LibraryModule {
  const read = createLibraryReadService({ registry: deps.repository, sources: [...sources, ...libraryOwnSources(deps.repository)] });
  return {
    library: createLibraryRouter(read),
    syllables: createSyllablesRouter(createSyllablesService(deps)),
    countForLanguage: (languageCode) => deps.repository.syllables.count(languageCode),
  };
}
