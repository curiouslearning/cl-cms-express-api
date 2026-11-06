// The language library (spec 019, CLT-121): the asset registry with stable keys, syllables, sentences, the unified
// read API and snapshots.
import type { Router } from 'express';
import { createLibraryReadService } from './library.read.service';
import { createLibraryRouter } from './library.routes';
import { createSyllablesService, type LibraryServiceDeps } from './library.service';
import { createLibraryMedia } from './library.media';
import { createSyllablesRouter } from './library.syllables.routes';
import { libraryOwnSources } from './library.sources';
import type { AssetSource } from './library.source';
import { DEFAULT_MEDIA_LIMIT, type MediaLimits } from '@/shared/http/media-types';
import type { ObjectStore } from '@/shared/storage/object-store';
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
export { LIBRARY_OBJECT_PREFIXES } from './library.media';
export type { AssetSource, SourceItem } from './library.source';
export type { LibraryAssetSummary, LibraryPage, LibrarySummary } from './library.types';

/** One live content version that references an asset (apps' `Usage`; the library passes it through). */
export interface UsagePorts {
  usages: (targets: readonly { type: string; id: string }[]) => Promise<unknown[]>;
}

export interface LibraryModuleDeps extends LibraryServiceDeps {
  /** Where the audio files are stored. */
  objects: ObjectStore;
  /** Upload limit per file (default 5 MB) and where uploads stream to. */
  mediaLimits?: { media?: number | undefined; tempRoot?: string | undefined } | undefined;
  /** Supplied by the apps feature (wired in app.ts): where an asset is used. */
  references: UsagePorts;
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
export function libraryModule({ sources, objects, mediaLimits = {}, references, ...deps }: LibraryModuleDeps): LibraryModule {
  const syllables = createSyllablesService(deps);
  const media = createLibraryMedia({ repository: deps.repository, objects, syllables, ...(deps.now ? { now: deps.now } : {}) });
  const limits: MediaLimits = { media: mediaLimits.media ?? DEFAULT_MEDIA_LIMIT, tempRoot: mediaLimits.tempRoot };
  const read = createLibraryReadService({ registry: deps.repository, sources: [...sources, ...libraryOwnSources(deps.repository)] });
  return {
    library: createLibraryRouter(read),
    syllables: createSyllablesRouter(syllables, media, limits, (id) => references.usages([{ type: 'syllable', id }])),
    countForLanguage: (languageCode) => deps.repository.syllables.count(languageCode),
  };
}
