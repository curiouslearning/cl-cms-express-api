// The language library (spec 019, CLT-121): the asset registry with stable keys, syllables, sentences, the unified
// read API and snapshots. This task (T004) adds the registry and its writer; routes arrive with later tasks.
export { libraryAssetsTable } from './library.schema';
export {
  createMockRegistry,
  createPostgresLibraryRepository,
  createPostgresRegistryWriter,
  type MockRegistry,
} from './library.registry';
export type { LibraryAssetRecord, LibraryRepository } from './library.repository';
export { baseKeyOf, slugOf } from './library.keys';
