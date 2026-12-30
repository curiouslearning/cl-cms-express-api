import { and, count, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { asTransaction } from '@/shared/data/unit-of-work';
import type { Database } from '@/shared/db/client';
import { isUniqueViolation } from '@/shared/db/rows';
import { TIMED_OUT_ERROR, type RevisionHead, type RevisionsRepository, type StartInput, type StartResult } from './revisions.repository';
import { revisionsTable as revisions } from './revisions.schema';
import { startWithRetry } from './revisions.start';

/** Every column but `files` and `provenance`: status reads never load them (research R2). */
const headColumns = {
  number: revisions.number,
  state: revisions.state,
  startedBy: revisions.startedBy,
  bucket: revisions.bucket,
  startedAt: revisions.startedAt,
  finishedAt: revisions.finishedAt,
  summary: revisions.summary,
  warnings: revisions.warnings,
  error: revisions.error,
  rollbackOf: revisions.rollbackOf,
  manifests: revisions.manifests,
};

const isRunning = eq(revisions.state, 'running');

/** Postgres implementation of RevisionsRepository; behaves like the mock. */
export function createPostgresRevisionsRepository(db: Database): RevisionsRepository {
  const findRunning = async (staleBefore: Date): Promise<RevisionHead | undefined> =>
    (await db.select(headColumns).from(revisions).where(and(isRunning, gte(revisions.startedAt, staleBefore))))[0];

  const attempt = ({ startedBy, bucket, startedAt, staleBefore, rollbackOf }: StartInput): Promise<StartResult> =>
    db.transaction(async (tx) => {
      await tx
        .update(revisions)
        .set({ state: 'failed', finishedAt: startedAt, error: TIMED_OUT_ERROR })
        .where(and(isRunning, lt(revisions.startedAt, staleBefore)));
      const [blocking] = await tx.select(headColumns).from(revisions).where(isRunning);
      if (blocking) return { started: false, running: blocking };
      const next = sql<number>`(select coalesce(max(${revisions.number}), 0) + 1 from ${revisions})`;
      const [row] = await tx
        .insert(revisions)
        .values({ number: next, state: 'running', startedBy, bucket, startedAt, warnings: [], rollbackOf: rollbackOf ?? null })
        .returning(headColumns);
      if (row === undefined) throw new Error('Expected one revision row, got none');
      return { started: true, revision: row };
    });

  const update = async (number: number, patch: Partial<typeof revisions.$inferInsert>, on: Pick<Database, 'update'> = db): Promise<RevisionHead | undefined> =>
    (
      await on
        .update(revisions)
        .set(patch)
        .where(and(eq(revisions.number, number), isRunning))
        .returning(headColumns)
    )[0];

  return {
    // The unique violation of a simultaneous start is caught outside the transaction (research R3).
    start: (input) => startWithRetry({ attempt: () => attempt(input), findRunning: () => findRunning(input.staleBefore), isUniqueViolation }),

    holds: async (number) =>
      (await db.select({ number: revisions.number }).from(revisions).where(and(eq(revisions.number, number), isRunning))).length > 0,

    finish: (number, { finishedAt, files, summary, warnings, manifests, provenance }, unit) =>
      update(number, { state: 'published', finishedAt, files, summary, warnings, manifests, provenance }, asTransaction(unit)),

    fail: (number, { finishedAt, error, files, summary }) => update(number, { state: 'failed', finishedAt, error, files, summary }),

    findLive: async () =>
      (
        await db
          .select(headColumns)
          .from(revisions)
          .where(eq(revisions.state, 'published'))
          .orderBy(desc(revisions.number))
          .limit(1)
      )[0],

    findRunning,

    findRecent: async (limit) => db.select().from(revisions).orderBy(desc(revisions.number)).limit(limit),

    findPage: async ({ limit, offset }) => {
      const [rows, totals] = await Promise.all([
        db.select(headColumns).from(revisions).orderBy(desc(revisions.number)).limit(limit).offset(offset),
        db.select({ total: count() }).from(revisions),
      ]);
      return { rows, total: totals[0]?.total ?? 0 };
    },

    findByNumber: async (number) => (await db.select().from(revisions).where(eq(revisions.number, number)))[0],

    findShipping: async (itemId, number) => {
      const listsIt = JSON.stringify([{ json: { apps: [{ packs: [{ id: itemId }] }] } }]);
      const [row] = await db
        .select()
        .from(revisions)
        .where(
          and(
            eq(revisions.state, 'published'),
            number === undefined ? undefined : eq(revisions.number, number),
            sql`${revisions.files}::jsonb @> ${listsIt}::jsonb`,
          ),
        )
        .orderBy(desc(revisions.number))
        .limit(1);
      return row;
    },
  };
}
