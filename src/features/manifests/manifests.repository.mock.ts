import { manifestsFixtures } from './manifests.fixtures';
import { byTypeThenName, type ManifestRecord, type ManifestsRepository } from './manifests.repository';

/** In-memory manifests repository over a private copy of the seed. */
export function createMockManifestsRepository(
  seed: ManifestRecord[] = manifestsFixtures(),
): ManifestsRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.id, row]));

  return {
    findAll: () =>
      Promise.resolve(
        structuredClone([...rows.values()]).sort(byTypeThenName),
      ),

    findById: (id) => Promise.resolve(structuredClone(rows.get(id))),

    insert: (row) => {
      rows.set(row.id, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    update: (id, patch) => {
      const row = rows.get(id);
      if (row) Object.assign(row, structuredClone(patch));
      return Promise.resolve(structuredClone(row));
    },

    deleteById: (id) => Promise.resolve(rows.delete(id)),
  };
}
