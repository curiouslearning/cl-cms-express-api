import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import { asTransaction } from '@/shared/data/unit-of-work';
import type { Database } from '@/shared/db/client';
import type { AddReviewResult, NewReview, ReviewsRepository, ReviewState, StateReview } from './library.reviews.repository';
import { libraryAssetsTable, libraryReviewsTable } from './library.schema';

export interface PostgresReviewsOptions {
  /** Locks the language row FOR SHARE in the write's transaction, false when it is gone (the languages feature's; wired in repositories.ts). */
  lockLanguage?: (tx: DbTx, code: string) => Promise<boolean>;
}

const t = libraryReviewsTable;
const a = libraryAssetsTable;
/** A `StateReview`: comments and authors are not read for a list. */
const stateColumns = { assetId: t.assetId, audioVersionId: t.audioVersionId, state: t.state, contentFingerprint: t.contentFingerprint, createdAt: t.createdAt };

/** Reviews on Postgres (Git Issue #40): the same results and order as the mock. */
export function createPostgresReviewsRepository(db: Database, { lockLanguage = () => Promise.resolve(true) }: PostgresReviewsOptions = {}): ReviewsRepository {
  const add = async (tx: DbTx, review: NewReview, unlessState: readonly ReviewState[]): Promise<AddReviewResult> => {
    if (!(await lockLanguage(tx, review.languageCode))) return { outcome: 'no-language' };
    // A delete retires the row in its own transaction: this waits for it, or makes it wait.
    const [asset] = await tx.select({ id: a.id }).from(a).where(and(eq(a.id, review.assetId), isNull(a.retiredAt))).for('share');
    if (!asset) return { outcome: 'no-asset' };
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-review:${review.audioVersionId ?? review.assetId}`}))`);
    const target = review.audioVersionId === null ? isNull(t.audioVersionId) : eq(t.audioVersionId, review.audioVersionId);
    const [current] = await tx.select({ state: t.state }).from(t).where(and(eq(t.assetId, review.assetId), target, isNotNull(t.state))).orderBy(desc(t.seq)).limit(1);
    const state = current?.state;
    if (state && unlessState.includes(state)) return { outcome: 'refused', state };
    const [row] = await tx.insert(t).values({ ...review, createdAt: review.createdAt() }).returning();
    if (!row) throw new Error('The review was not stored');
    return { outcome: 'added', review: row };
  };

  return {
    add: (review, unlessState = [], unit) => (unit ? add(asTransaction(unit), review, unlessState) : db.transaction((tx) => add(tx, review, unlessState))),
    listFor: async (assetId, { limit, offset }) => {
      const items = await db.select().from(t).where(eq(t.assetId, assetId)).orderBy(desc(t.seq)).limit(limit).offset(offset);
      return { items, total: await db.$count(t, eq(t.assetId, assetId)) };
    },
    currentOf: async (assetId) =>
      (await db
        .selectDistinctOn([t.audioVersionId], stateColumns)
        .from(t)
        .where(and(eq(t.assetId, assetId), isNotNull(t.state)))
        .orderBy(t.audioVersionId, desc(t.seq))) as StateReview[],
    currentByLanguage: async (languageCode) => {
      const rows = await db
        .selectDistinctOn([t.assetId], stateColumns)
        .from(t)
        .where(and(eq(t.languageCode, languageCode), isNull(t.audioVersionId), isNotNull(t.state)))
        .orderBy(t.assetId, desc(t.seq));
      return new Map(rows.map((row) => [row.assetId, row as StateReview]));
    },
    currentRecordingsByLanguage: async (languageCode) => {
      const rows = await db
        .selectDistinctOn([t.audioVersionId], stateColumns)
        .from(t)
        .where(and(eq(t.languageCode, languageCode), isNotNull(t.audioVersionId), isNotNull(t.state)))
        .orderBy(t.audioVersionId, desc(t.seq));
      return new Map(rows.flatMap((row) => (row.audioVersionId === null ? [] : [[row.audioVersionId, row as StateReview] as const])));
    },
  };
}

/** Deletes a language's reviews inside the caller's transaction (the language delete). */
export const deleteReviewsOfLanguage = async (tx: DbTx, languageCode: string): Promise<void> => {
  await tx.delete(t).where(eq(t.languageCode, languageCode));
};
