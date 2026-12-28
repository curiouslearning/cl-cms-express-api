import { and, eq, inArray, sql } from 'drizzle-orm';
import { BatchError, asTransaction } from '@/shared/data/unit-of-work';
import type { Database } from '@/shared/db/client';
import { newestFirst, type MediaDraftsRepository } from './library.media-drafts.repository';
import { libraryMediaDraftsTable } from './library.schema';

/** Media drafts on Postgres (Git Issue #83): the same results and order as the mock. */
export function createPostgresMediaDraftsRepository(db: Database): MediaDraftsRepository {
  const t = libraryMediaDraftsTable;
  return {
    insert: (draft) =>
      db.transaction(async (tx) => {
        // Two writes of one slot never interleave: the second waits, then supersedes the first one's draft.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-media-draft:${draft.slot}`}))`);
        const [superseded] = await tx
          .update(t)
          .set({ status: 'superseded' })
          .where(and(eq(t.slot, draft.slot), eq(t.status, 'pending')))
          .returning();
        const [row] = await tx.insert(t).values({ ...draft, status: 'pending' }).returning();
        if (!row) throw new Error('The media draft was not stored');
        return { draft: row, superseded };
      }),
    find: async (id) => (await db.select().from(t).where(eq(t.id, id)))[0],
    findAccepted: async (objectKey) => (await db.select().from(t).where(and(eq(t.objectKey, objectKey), eq(t.status, 'accepted')))).sort(newestFirst)[0],
    countPending: async (languageCode) => {
      const rows = await db
        .select({ assetId: t.assetId, count: sql<number>`count(*)::int` })
        .from(t)
        .where(and(eq(t.languageCode, languageCode), eq(t.status, 'pending')))
        .groupBy(t.assetId);
      return new Map(rows.map((row) => [row.assetId, row.count]));
    },
    listPending: async (assetIds) => {
      if (assetIds.length === 0) return [];
      return (await db.select().from(t).where(and(inArray(t.assetId, [...assetIds]), eq(t.status, 'pending')))).sort(newestFirst);
    },
    review: async (id, { status, by, at }, unit) => {
      const [row] = await asTransaction(unit)
        .update(t)
        .set({ status, reviewedBy: by, reviewedAt: at })
        .where(and(eq(t.id, id), eq(t.status, 'pending')))
        .returning();
      if (!row) throw new BatchError(0, 'not-found');
      return row;
    },
    deleteFor: async (assetId, soundId) =>
      (await db
        .delete(t)
        .where(soundId === undefined ? eq(t.assetId, assetId) : and(eq(t.assetId, assetId), eq(t.soundId, soundId)))
        .returning()).sort(newestFirst),
  };
}
