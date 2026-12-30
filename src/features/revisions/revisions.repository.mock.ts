import { asMockUnit } from '@/shared/data/unit-of-work';
import { revisionsFixtures } from './revisions.fixtures';
import { packIdsOf } from './revisions.files';
import {
  headOf,
  TIMED_OUT_ERROR,
  type RevisionHead,
  type RevisionRecord,
  type RevisionsRepository,
} from './revisions.repository';

/**
 * In-memory revisions over a private copy of the seed. Every method runs synchronously inside its promise, so `start`
 * is atomic in one process, like the Postgres transaction.
 */
export function createMockRevisionsRepository(seed: RevisionRecord[] = revisionsFixtures()): RevisionsRepository {
  const rows = new Map<number, RevisionRecord>(seed.map((row) => [row.number, structuredClone(row)]));
  const head = (row: RevisionRecord): RevisionHead => structuredClone(headOf(row));
  const running = (): RevisionRecord | undefined => [...rows.values()].find((row) => row.state === 'running');
  const highest = (rowsOf: RevisionRecord[]): RevisionRecord | undefined =>
    rowsOf.reduce<RevisionRecord | undefined>((best, row) => (best === undefined || row.number > best.number ? row : best), undefined);

  const update = (number: number, patch: Partial<RevisionRecord>): Promise<RevisionHead | undefined> => {
    const row = rows.get(number);
    if (row?.state !== 'running') return Promise.resolve(undefined);
    const next = { ...row, ...structuredClone(patch) };
    rows.set(number, next);
    return Promise.resolve(head(next));
  };

  return {
    start: ({ startedBy, bucket, startedAt, staleBefore, rollbackOf }) => {
      for (const row of rows.values()) {
        if (row.state === 'running' && row.startedAt < staleBefore) {
          rows.set(row.number, { ...row, state: 'failed', finishedAt: startedAt, error: { ...TIMED_OUT_ERROR } });
        }
      }
      const blocking = running();
      if (blocking) return Promise.resolve({ started: false, running: head(blocking) });
      const row: RevisionRecord = {
        number: (highest([...rows.values()])?.number ?? 0) + 1,
        state: 'running',
        startedBy,
        bucket,
        startedAt,
        finishedAt: null,
        files: null,
        summary: null,
        warnings: [],
        error: null,
        rollbackOf: rollbackOf ?? null,
        manifests: null,
        provenance: null,
      };
      rows.set(row.number, structuredClone(row));
      return Promise.resolve({ started: true, revision: head(row) });
    },

    holds: (number) => Promise.resolve(rows.get(number)?.state === 'running'),

    finish: (number, { finishedAt, files, summary, warnings, manifests, provenance }, unit) => {
      const before = rows.get(number);
      if (before !== undefined) asMockUnit(unit).undo.push(() => rows.set(number, before));
      return update(number, { state: 'published', finishedAt, files, summary, warnings, manifests, provenance });
    },

    fail: (number, { finishedAt, error, files, summary }) => update(number, { state: 'failed', finishedAt, error, files, summary }),

    findLive: () => {
      const live = highest([...rows.values()].filter((row) => row.state === 'published'));
      return Promise.resolve(live && head(live));
    },

    findRunning: (staleBefore) => {
      const row = running();
      return Promise.resolve(row && row.startedAt >= staleBefore ? head(row) : undefined);
    },

    findRecent: (limit) =>
      Promise.resolve(
        [...rows.values()]
          .sort((a, b) => b.number - a.number)
          .slice(0, limit)
          .map((row) => structuredClone(row)),
      ),

    findPage: ({ limit, offset }) => {
      const all = [...rows.values()].sort((a, b) => b.number - a.number);
      return Promise.resolve({ rows: all.slice(offset, offset + limit).map(head), total: all.length });
    },

    findByNumber: (number) => {
      const row = rows.get(number);
      return Promise.resolve(row && structuredClone(row));
    },

    findShipping: (itemId, number) => {
      const row = highest(
        [...rows.values()].filter((one) => one.state === 'published' && (number === undefined || one.number === number) && packIdsOf(one.files).has(itemId)),
      );
      return Promise.resolve(row && structuredClone(row));
    },
  };
}
