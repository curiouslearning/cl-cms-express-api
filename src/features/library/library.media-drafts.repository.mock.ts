import { BatchError, asMockUnit } from '@/shared/data/unit-of-work';
import { newestFirst, type MediaDraftRecord, type MediaDraftsRepository } from './library.media-drafts.repository';

/** In-memory media drafts (Git Issue #83), seeded with `seed` (a copy each). */
export function createMockMediaDraftsRepository(seed: readonly MediaDraftRecord[] = []): MediaDraftsRepository {
  const drafts = new Map<string, MediaDraftRecord>(seed.map((row) => [row.id, { ...row }]));
  let seq = Math.max(0, ...seed.map((row) => row.seq));
  const copy = (row: MediaDraftRecord): MediaDraftRecord => ({ ...row });

  return {
    insert: (draft, unit) => {
      const earlier = [...drafts.values()].find((row) => row.slot === draft.slot && row.status === 'pending');
      if (earlier) earlier.status = 'superseded';
      seq += 1;
      const row: MediaDraftRecord = { ...draft, status: 'pending', reviewedBy: null, reviewedAt: null, seq };
      drafts.set(row.id, row);
      asMockUnit(unit).undo.push(() => {
        drafts.delete(row.id);
        if (earlier) earlier.status = 'pending';
      });
      return Promise.resolve({ draft: copy(row), superseded: earlier ? copy(earlier) : undefined });
    },
    find: (id) => {
      const row = drafts.get(id);
      return Promise.resolve(row ? copy(row) : undefined);
    },
    findAccepted: (objectKey) => {
      const [row] = [...drafts.values()].filter((one) => one.objectKey === objectKey && one.status === 'accepted').sort(newestFirst);
      return Promise.resolve(row ? copy(row) : undefined);
    },
    countPending: (languageCode) => {
      const counts = new Map<string, number>();
      for (const row of drafts.values()) if (row.languageCode === languageCode && row.status === 'pending') counts.set(row.assetId, (counts.get(row.assetId) ?? 0) + 1);
      return Promise.resolve(counts);
    },
    listPending: (assetIds) => {
      const wanted = new Set(assetIds);
      return Promise.resolve([...drafts.values()].filter((row) => wanted.has(row.assetId) && row.status === 'pending').sort(newestFirst).map(copy));
    },
    review: (id, { status, by, at }, unit) => {
      const row = drafts.get(id);
      if (row?.status !== 'pending') return Promise.reject(new BatchError(0, 'not-found'));
      const before = copy(row);
      asMockUnit(unit).undo.push(() => {
        Object.assign(row, before);
      });
      Object.assign(row, { status, reviewedBy: by, reviewedAt: at });
      return Promise.resolve(copy(row));
    },
    deleteFor: (assetId, soundId) => {
      const gone = [...drafts.values()].filter((row) => row.assetId === assetId && (soundId === undefined || row.soundId === soundId));
      for (const row of gone) drafts.delete(row.id);
      return Promise.resolve(gone.sort(newestFirst).map(copy));
    },
  };
}
