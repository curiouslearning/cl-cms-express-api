import type { manifestsTable } from './manifests.schema';

/** A stored manifest: the table row (constitution II), without the Postgres insertion order. */
export type ManifestRecord = Omit<typeof manifestsTable.$inferSelect, 'seq'>;

export type ManifestPatch = Partial<Omit<ManifestRecord, 'id' | 'createdAt'>>;

/** List order shared by every implementation: type, then name (locale-aware); ties keep insertion order. */
export const byTypeThenName = (a: ManifestRecord, b: ManifestRecord): number =>
  a.type.localeCompare(b.type) || a.name.localeCompare(b.name);

/**
 * Data-access port for curated manifests. Implementations: `manifests.repository.mock.ts` and
 * `manifests.repository.postgres.ts`; both pass `__tests__/manifests.repository.feature`.
 */
export interface ManifestsRepository {
  /** By type, then name. */
  findAll: () => Promise<ManifestRecord[]>;
  findById: (id: string) => Promise<ManifestRecord | undefined>;
  /** Stores the manifest; an existing manifest with the same id is replaced. */
  insert: (row: ManifestRecord) => Promise<ManifestRecord>;
  /** An empty patch returns the manifest unchanged; undefined when the id is unknown. */
  update: (id: string, patch: ManifestPatch) => Promise<ManifestRecord | undefined>;
  deleteById: (id: string) => Promise<boolean>;
}
