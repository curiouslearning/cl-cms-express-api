import type { ManifestEntry, ManifestType } from './manifests.types';

export interface ManifestRecord {
  id: string;
  type: ManifestType;
  name: string;
  /** Language manifests only; "" for `other`. */
  langCode: string;
  displayName: string;
  displayNameNative: string;
  description: string;
  enabled: boolean;
  entries: ManifestEntry[];
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ManifestPatch = Partial<Omit<ManifestRecord, 'id' | 'createdAt'>>;

/** Data-access port for curated manifests. */
export interface ManifestsRepository {
  findAll: () => Promise<ManifestRecord[]>;
  findById: (id: string) => Promise<ManifestRecord | undefined>;
  insert: (row: ManifestRecord) => Promise<ManifestRecord>;
  update: (id: string, patch: ManifestPatch) => Promise<ManifestRecord | undefined>;
  deleteById: (id: string) => Promise<boolean>;
}
