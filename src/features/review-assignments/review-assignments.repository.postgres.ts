import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbTx } from '@/shared/data/asset-registry';
import { asTransaction } from '@/shared/data/unit-of-work';
import type { Database } from '@/shared/db/client';
import { answerOutcome, type AssignmentRecord, type ReviewAssignmentsRepository, type StoredAssignment } from './review-assignments.repository';
import { reviewAssignmentChecksTable, reviewAssignmentsTable } from './review-assignments.schema';

const a = reviewAssignmentsTable;
const c = reviewAssignmentChecksTable;

/** Rows per insert: Postgres takes at most 65,535 values a statement. */
const CHUNK = 1000;

export interface PostgresReviewAssignmentsOptions {
  /** Locks the language row FOR SHARE in the write's transaction, false when it is gone (the languages feature's; wired in repositories.ts). */
  lockLanguage?: (tx: DbTx, code: string) => Promise<boolean>;
}

/** Review assignments on Postgres (Git Issue #62): the same results and order as the mock. */
export function createPostgresReviewAssignmentsRepository(db: Database, { lockLanguage = () => Promise.resolve(true) }: PostgresReviewAssignmentsOptions = {}): ReviewAssignmentsRepository {
  const withProgress = async (assignments: AssignmentRecord[]): Promise<StoredAssignment[]> => {
    if (assignments.length === 0) return [];
    const count = (condition = sql`true`) => sql<number>`(count(distinct ${c.assetId}) filter (where ${condition}))::int`;
    const rows = await db
      .select({ id: c.assignmentId, items: count(), open: count(sql`${c.verdict} is null`), problems: count(sql`${c.verdict} = 'problem'`) })
      .from(c)
      .where(
        inArray(
          c.assignmentId,
          assignments.map(({ id }) => id),
        ),
      )
      .groupBy(c.assignmentId);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return assignments.map((assignment) => {
      const { items, open, problems } = byId.get(assignment.id) ?? { items: 0, open: 0, problems: 0 };
      return { assignment, progress: { items, done: items - open, problems } };
    });
  };
  /** The assignment locked to the end of `tx`. */
  const locked = async (tx: DbTx, id: string): Promise<AssignmentRecord | undefined> => (await tx.select().from(a).where(eq(a.id, id)).for('update'))[0];

  return {
    insert: (assignment, checks) =>
      db.transaction(async (tx) => {
        if (!(await lockLanguage(tx, assignment.languageCode))) return 'no-language';
        await tx.insert(a).values(assignment);
        for (let from = 0; from < checks.length; from += CHUNK) {
          await tx.insert(c).values(checks.slice(from, from + CHUNK).map((check) => ({ ...check, assignmentId: assignment.id })));
        }
        return 'stored';
      }),
    findAll: async ({ languageCode, reviewerId } = {}) =>
      withProgress(
        await db
          .select()
          .from(a)
          .where(and(languageCode === undefined ? undefined : eq(a.languageCode, languageCode), reviewerId === undefined ? undefined : eq(a.reviewerId, reviewerId)))
          .orderBy(desc(a.seq)),
      ),
    findById: async (id) => (await withProgress(await db.select().from(a).where(eq(a.id, id))))[0],
    checksOf: (id) => db.select().from(c).where(eq(c.assignmentId, id)).orderBy(asc(c.position), asc(c.place)),
    update: (id, change) =>
      db.transaction(async (tx) => {
        const assignment = await locked(tx, id);
        if (!assignment) return 'not-found';
        if (assignment.cancelledAt !== null) return 'cancelled';
        // Read holding the assignment, which an answer holds too: the last one is either seen here or refused as cancelled.
        if (change.cancelledAt && (await tx.$count(c, and(eq(c.assignmentId, id), isNull(c.verdict)))) === 0) return 'done';
        await tx.update(a).set(change).where(eq(a.id, id));
        return 'updated';
      }),
    answer: async (given, unit) => {
      const { assignmentId, checkId, reviewerId: _reviewerId, seenAt: _seenAt, ...answer } = given;
      const tx = asTransaction(unit);
      const assignment = await locked(tx, assignmentId);
      const [check] = await tx
        .select()
        .from(c)
        .where(and(eq(c.assignmentId, assignmentId), eq(c.id, checkId)));
      const outcome = answerOutcome(assignment, check, given);
      if (outcome === 'answered') await tx.update(c).set(answer).where(eq(c.id, checkId));
      return outcome;
    },
  };
}

/** Deletes a language's assignments and their checks inside the caller's transaction (the language delete). */
export const deleteReviewAssignmentsOfLanguage = async (tx: DbTx, languageCode: string): Promise<void> => {
  // The assignments first: the order an answer takes them in.
  const gone = await tx.delete(a).where(eq(a.languageCode, languageCode)).returning({ id: a.id });
  if (gone.length > 0) {
    await tx.delete(c).where(
      inArray(
        c.assignmentId,
        gone.map(({ id }) => id),
      ),
    );
  }
};
