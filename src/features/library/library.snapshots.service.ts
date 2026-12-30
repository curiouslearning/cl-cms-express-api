import { NotFoundError, ValidationError } from '@/shared/http/errors';
import { ASSET_TYPES, type AssetType } from '@/shared/data/asset-registry';
import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { LibraryRepository, SnapshotItemRecord, SnapshotRecord } from './library.repository';
import type { LibrarySnapshot, LibrarySnapshotDetail, LibrarySnapshotPage, SnapshotItem } from './library.types';

export interface SnapshotsServiceDeps {
  repository: LibraryRepository;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  /** Runs before the snapshot: keeps what a letter's audio fingerprint is made of where no write did (Git Issue #39). */
  settleAudio?: (languageCode: string) => Promise<void>;
  /** The clock; its UTC day names the snapshot. */
  now?: () => Date;
}

export interface CapturedSnapshot {
  items: SnapshotItem[];
  keep: (unit: UnitHandle) => Promise<string>;
}

export interface SnapshotsService {
  /** `created` is false when the library was identical to the latest snapshot (nothing was stored). */
  create: (languageCode: string, createdBy: string) => Promise<{ snapshot: LibrarySnapshotDetail; created: boolean }>;
  /**
   * What a snapshot of the language would hold now, stored only by `keep` inside the caller's unit (Git Issue #58): with
   * `created_at` the moment it was read. `keep` answers its id, the latest snapshot's when that one is identical.
   */
  capture: (languageCode: string, createdBy: string) => Promise<CapturedSnapshot>;
  /**
   * The reads take `showAuthor`: the creator's email is for editors only; everyone else gets `createdBy: null`
   * (a creator's email is personal data). `create` is editor-only and answers with the email.
   */
  get: (id: string, showAuthor: boolean) => Promise<LibrarySnapshotDetail>;
  /** One item as the snapshot holds it; 404 for an unknown snapshot, or an asset it does not hold. */
  item: (id: string, assetId: string) => Promise<SnapshotItemRecord>;
  latest: (languageCode: string, showAuthor: boolean) => Promise<LibrarySnapshotDetail>;
  list: (languageCode: string, limit: number, offset: number, showAuthor: boolean) => Promise<LibrarySnapshotPage>;
  /** The newest snapshot's id, or null (for the library summary). */
  latestId: (languageCode: string) => Promise<string | null>;
}

const emptyCounts = (): Record<AssetType, number> => Object.fromEntries(ASSET_TYPES.map((type) => [type, 0])) as Record<AssetType, number>;

const present = (record: SnapshotRecord, byType: Record<string, number>, showAuthor: boolean): LibrarySnapshot => ({
  id: record.id,
  languageCode: record.languageCode,
  day: record.day,
  n: record.n,
  digest: record.digest,
  assetCount: record.assetCount,
  counts: { ...emptyCounts(), ...byType },
  createdAt: record.createdAt.toISOString(),
  createdBy: showAuthor ? record.createdBy : null,
});

const presentItem = (item: Omit<SnapshotItemRecord, 'snapshotId'>): SnapshotItem => ({
  assetId: item.assetId,
  type: item.assetType as AssetType,
  key: item.key,
  text: item.text,
  contentFingerprint: item.contentFingerprint,
  audioFingerprint: item.audioFingerprint,
});

/** Snapshot rules (spec 019, FR-016 to FR-018): on demand, deduplicated, immutable. */
export function createSnapshotsService({ repository, languageExists, settleAudio = () => Promise.resolve(), now = () => new Date() }: SnapshotsServiceDeps): SnapshotsService {
  const store = repository.snapshots;

  const detail = (record: SnapshotRecord, items: SnapshotItemRecord[], showAuthor: boolean): LibrarySnapshotDetail => {
    const byType: Record<string, number> = {};
    for (const item of items) byType[item.assetType] = (byType[item.assetType] ?? 0) + 1;
    return { ...present(record, byType, showAuthor), items: items.map(presentItem) };
  };
  const unknownLanguage = (code: string): ValidationError =>
    new ValidationError(`Unknown language "${code}"`, [{ path: ['languageCode'], message: `Unknown language "${code}"` }]);

  return {
    create: async (languageCode, createdBy) => {
      if (!(await languageExists(languageCode))) throw unknownLanguage(languageCode);
      await settleAudio(languageCode);
      const result = await store.create(languageCode, now, createdBy);
      if (result === 'no-language') throw unknownLanguage(languageCode);
      return { snapshot: detail(result.snapshot, result.items, true), created: !result.unchanged };
    },

    capture: async (languageCode, createdBy) => {
      if (!(await languageExists(languageCode))) throw unknownLanguage(languageCode);
      await settleAudio(languageCode);
      const draft = await store.capture(languageCode, now, createdBy);
      return {
        items: draft.rows.map((row) => presentItem({ ...row, assetId: row.id })),
        keep: async (unit) => {
          const kept = await store.keep(draft, unit);
          if (kept === 'no-language') throw unknownLanguage(languageCode);
          return kept.snapshot.id;
        },
      };
    },

    get: async (id, showAuthor) => {
      const found = await store.get(id);
      if (!found) throw new NotFoundError(`Snapshot "${id}" not found`);
      return detail(found.snapshot, found.items, showAuthor);
    },

    item: async (id, assetId) => {
      const found = (await store.get(id))?.items.find((item) => item.assetId === assetId);
      if (!found) throw new NotFoundError(`Snapshot "${id}" holds no asset "${assetId}"`);
      return found;
    },

    latest: async (languageCode, showAuthor) => {
      const latest = await store.latest(languageCode);
      const found = latest ? await store.get(latest.id) : undefined;
      if (!found) throw new NotFoundError(`"${languageCode}" has no snapshot yet`);
      return detail(found.snapshot, found.items, showAuthor);
    },

    list: async (languageCode, limit, offset, showAuthor) => {
      const page = await store.list(languageCode, limit, offset);
      const counts = await store.counts(page.items.map((snapshot) => snapshot.id));
      return { items: page.items.map((snapshot) => present(snapshot, counts.get(snapshot.id) ?? {}, showAuthor)), total: page.total, limit, offset };
    },

    latestId: async (languageCode) => (await store.latest(languageCode))?.id ?? null,
  };
}
