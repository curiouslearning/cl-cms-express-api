import { NotFoundError, ValidationError } from '@/shared/http/errors';
import { ASSET_TYPES, type AssetType } from '@/shared/data/asset-registry';
import type { LibraryRepository, SnapshotItemRecord, SnapshotRecord } from './library.repository';
import type { LibrarySnapshot, LibrarySnapshotDetail, LibrarySnapshotPage, SnapshotItem } from './library.types';

export interface SnapshotsServiceDeps {
  repository: LibraryRepository;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  /** The clock; its UTC day names the snapshot. */
  now?: () => Date;
}

export interface SnapshotsService {
  /** `created` is false when the library was identical to the latest snapshot (nothing was stored). */
  create: (languageCode: string, createdBy: string) => Promise<{ snapshot: LibrarySnapshotDetail; created: boolean }>;
  get: (id: string) => Promise<LibrarySnapshotDetail>;
  latest: (languageCode: string) => Promise<LibrarySnapshotDetail>;
  list: (languageCode: string, limit: number, offset: number) => Promise<LibrarySnapshotPage>;
  /** The newest snapshot's id, or null (for the library summary). */
  latestId: (languageCode: string) => Promise<string | null>;
}

const emptyCounts = (): Record<AssetType, number> => Object.fromEntries(ASSET_TYPES.map((type) => [type, 0])) as Record<AssetType, number>;

const present = (record: SnapshotRecord, byType: Record<string, number>): LibrarySnapshot => ({
  id: record.id,
  languageCode: record.languageCode,
  day: record.day,
  n: record.n,
  digest: record.digest,
  assetCount: record.assetCount,
  counts: { ...emptyCounts(), ...byType },
  createdAt: record.createdAt.toISOString(),
  createdBy: record.createdBy,
});

const presentItem = (item: SnapshotItemRecord): SnapshotItem => ({
  assetId: item.assetId,
  type: item.assetType as AssetType,
  key: item.key,
  text: item.text,
  contentFingerprint: item.contentFingerprint,
  audioFingerprint: item.audioFingerprint,
});

/** Snapshot rules (spec 019, FR-016 to FR-018): on demand, deduplicated, immutable. */
export function createSnapshotsService({ repository, languageExists, now = () => new Date() }: SnapshotsServiceDeps): SnapshotsService {
  const store = repository.snapshots;

  const detail = (record: SnapshotRecord, items: SnapshotItemRecord[]): LibrarySnapshotDetail => {
    const byType: Record<string, number> = {};
    for (const item of items) byType[item.assetType] = (byType[item.assetType] ?? 0) + 1;
    return { ...present(record, byType), items: items.map(presentItem) };
  };
  const unknownLanguage = (code: string): ValidationError =>
    new ValidationError(`Unknown language "${code}"`, [{ path: ['languageCode'], message: `Unknown language "${code}"` }]);

  return {
    create: async (languageCode, createdBy) => {
      if (!(await languageExists(languageCode))) throw unknownLanguage(languageCode);
      const result = await store.create(languageCode, now(), createdBy);
      if (result === 'no-language') throw unknownLanguage(languageCode);
      return { snapshot: detail(result.snapshot, result.items), created: !result.unchanged };
    },

    get: async (id) => {
      const found = await store.get(id);
      if (!found) throw new NotFoundError(`Snapshot "${id}" not found`);
      return detail(found.snapshot, found.items);
    },

    latest: async (languageCode) => {
      const latest = await store.latest(languageCode);
      const found = latest ? await store.get(latest.id) : undefined;
      if (!found) throw new NotFoundError(`"${languageCode}" has no snapshot yet`);
      return detail(found.snapshot, found.items);
    },

    list: async (languageCode, limit, offset) => {
      const page = await store.list(languageCode, limit, offset);
      const counts = await store.counts(page.items.map((snapshot) => snapshot.id));
      return { items: page.items.map((snapshot) => present(snapshot, counts.get(snapshot.id) ?? {})), total: page.total, limit, offset };
    },

    latestId: async (languageCode) => (await store.latest(languageCode))?.id ?? null,
  };
}
