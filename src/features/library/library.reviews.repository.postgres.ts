import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import type { Database } from '@/shared/db/client';
import { newestState, type ReviewsRepository, type StateReview } from './library.reviews.repository';
import { libraryReviewsTable } from './library.schema';

export interface PostgresReviewsOptions {
  /** Locks the language row FOR SHARE in the write's transaction, false when it is gone (the languages feature's; wired in repositories.ts). */
  lockLanguage?: (tx: DbTx, code: string) => Promise<boolean>;
}

const t = libraryReviewsTable;

/** Reviews on Postgres (Git Issue #40): the same results and order as the mock. */
export function createPostgresReviewsRepository(db: Database, { lockLanguage = () => Promise.resolve(true) }: PostgresReviewsOptions = {}): ReviewsRepository {
  return {
    add: (review, unlessState = []) =>
      db.transaction(async (tx) => {
        if (!(await lockLanguage(tx, review.languageCode))) return { outcome: 'no-language' };
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-review:${review.audioVersionId ?? review.assetId}`}))`);
        const rows = await tx.select().from(t).where(eq(t.assetId, review.assetId)).orderBy(desc(t.seq));
        const state = newestState(rows, review.audioVersionId)?.state;
        if (state && unlessState.includes(state)) return { outcome: 'refused', state };
        const [row] = await tx.insert(t).values(review).returning();
        if (!row) throw new Error('The review was not stored');
        return { outcome: 'added', review: row };
      }),
    listFor: (assetId) => db.select().from(t).where(eq(t.assetId, assetId)).orderBy(desc(t.seq)),
    currentByLanguage: async (languageCode) => {
      const rows = await db
        .selectDistinctOn([t.assetId])
        .from(t)
        .where(and(eq(t.languageCode, languageCode), isNull(t.audioVersionId), isNotNull(t.state)))
        .orderBy(t.assetId, desc(t.seq));
      return new Map(rows.map((row) => [row.assetId, row as StateReview]));
    },
  };
}

/** Deletes a language's reviews inside the caller's transaction (the language delete). */
export const deleteReviewsOfLanguage = async (tx: DbTx, languageCode: string): Promise<void> => {
  await tx.delete(t).where(eq(t.languageCode, languageCode));
};
