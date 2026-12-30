import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createPostgresRepositories, type Repositories } from '@/shared/data/repositories';
import { lockLanguageForShare } from '@/features/languages';
import type { DbTx } from '@/shared/data/asset-registry';
import { eventually, resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import type { AnswerOutcome, CheckAnswer, NewAssignment, NewCheck } from '../review-assignments.repository';
import { createPostgresReviewAssignmentsRepository } from '../review-assignments.repository.postgres';
import { reviewAssignmentChecksTable, reviewAssignmentsTable } from '../review-assignments.schema';

const at = new Date('2026-12-30T10:00:00.000Z');
const BY = 'editor@curiouslearning.org';

/** Lets the held transaction go; also after a scenario that failed before it did, so the next one is not kept waiting. */
let release: () => void = () => undefined;
afterEach(() => {
  release();
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let repos: Repositories;
  let held: Promise<unknown> | undefined;
  let committed: unknown;
  let changing: Promise<string> | undefined;
  let answering: Promise<AnswerOutcome> | undefined;
  let deleting: Promise<unknown> | undefined;

  /** Starts a transaction on its own connection, runs `first`, then waits until released and commits. */
  const hold = async (first: (tx: DbTx) => Promise<void>): Promise<void> => {
    let started = (): void => undefined;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const go = new Promise<void>((resolve) => {
      release = resolve;
    });
    held = testDatabase().db.transaction(async (tx) => {
      await first(tx);
      started();
      await go;
    });
    await running;
  };

  const assignment = (id: string): NewAssignment => ({ id, kind: 'asset', languageCode: 'fr', title: id, checklist: 'text', reviewerId: 'ann', dueOn: '2027-01-15', createdAt: at, createdBy: BY });
  const check = (id: string): NewCheck => ({ id: `${id}-c1`, position: 1, place: 0, assetId: 'w1', assetType: 'word', subject: 'text', soundId: null });
  const answer: CheckAnswer = { assignmentId: 'a1', checkId: 'a1-c1', reviewerId: 'ann', verdict: 'ok', comment: null, audioVersionId: null, answeredAt: at, answeredBy: 'ann@example.org', seenAt: null };

  /** What an answer does: the review's insert and the answer in one unit, undone when the answer is refused. */
  const answerInUnit = async (beforeCommit: () => Promise<void> = () => Promise.resolve()): Promise<AnswerOutcome> => {
    const refused = new Error('refused');
    let outcome: AnswerOutcome = 'not-found';
    try {
      await repos.unitOfWork.run(async (unit) => {
        const review = { id: randomUUID(), assetId: 'w1', languageCode: 'fr', audioVersionId: null, state: 'nativeReviewed' as const, comment: null, contentFingerprint: 'c', via: 'session' as const, createdAt: () => at, createdBy: BY };
        expect((await repos.reviews.add(review, [], unit)).outcome).toBe('added');
        outcome = await repos.reviewAssignments.answer(answer, unit);
        if (outcome !== 'answered') throw refused;
        await beforeCommit();
      });
    } catch (error: unknown) {
      if (error !== refused) throw error;
    }
    return outcome;
  };

  given(/^a fresh database with the assignment "a1" of "ann" in "fr" over the word "w1"$/, async () => {
    await resetTestDatabase();
    const { db } = testDatabase();
    repos = createPostgresRepositories(db);
    await db.execute(sql`insert into library_assets (id, language_code, asset_type, key, text, content_fingerprint, created_at, updated_at) values ('w1', 'fr', 'word', 'fr.word.w1', 'w1', 'c', now(), now())`);
    expect(await repos.reviewAssignments.insert(assignment('a1'), [check('a1')])).toBe('stored');
  });

  given('an answer of "ann" is stored and not yet committed', async () => {
    let stored = (): void => undefined;
    const isStored = new Promise<void>((resolve) => {
      stored = resolve;
    });
    const go = new Promise<void>((resolve) => {
      release = resolve;
    });
    held = answerInUnit(() => {
      stored();
      return go;
    });
    await isStored;
  });
  given('a cancel of "a1" is stored and not yet committed', () =>
    hold(async (tx) => {
      await tx.update(reviewAssignmentsTable).set({ cancelledAt: at, cancelledBy: BY });
    }),
  );
  given(/^a change of the reviewer of "a1" to "(.*)" is stored and not yet committed$/, (reviewerId: string) =>
    hold(async (tx) => {
      await tx.update(reviewAssignmentsTable).set({ reviewerId });
    }),
  );
  given('making the assignment "a2" in "fr" has locked the language and not yet committed', async () => {
    let locked = (): void => undefined;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const go = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The repository's own insert, stopped right after the lock the app gives it.
    const making = createPostgresReviewAssignmentsRepository(testDatabase().db, {
      lockLanguage: async (tx, code) => {
        const there = await lockLanguageForShare(tx, code);
        locked();
        await go;
        return there;
      },
    });
    held = making.insert(assignment('a2'), [check('a2')]);
    await isLocked;
  });

  when('"a1" is cancelled', () => {
    changing = repos.reviewAssignments.update('a1', { cancelledAt: at, cancelledBy: BY });
  });
  when('"ann" answers', () => {
    answering = answerInUnit();
  });
  when('the language "fr" is deleted', () => {
    deleting = repos.languages.deleteByCode('fr');
  });

  // Seen in the database, so the scenario fails when nothing waits, whatever order the two sides finish in.
  then("it should be waiting for the held transaction's lock", () =>
    eventually(async () => {
      const waiting = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
      expect(waiting.rows[0]?.n).toBe(1);
    }),
  );
  when('the held transaction commits', async () => {
    release();
    committed = await held;
  });

  then('the assignment "a2" should have been stored', () => {
    expect(committed).toBe('stored');
  });
  then(/^the change should report "(.*)"$/, async (outcome: string) => {
    expect(await changing).toBe(outcome);
  });
  then(/^the answer should report "(.*)"$/, async (outcome: string) => {
    expect(await answering).toBe(outcome);
  });
  const stored = async (): Promise<{ verdict: string | null | undefined; reviews: number }> => ({
    verdict: (await repos.reviewAssignments.checksOf('a1'))[0]?.verdict,
    reviews: (await repos.reviews.listFor('w1', { limit: 1, offset: 0 })).total,
  });
  then('the word "w1" should be answered, its review stored', async () => {
    expect(await stored()).toEqual({ verdict: 'ok', reviews: 1 });
  });
  then('the word "w1" should not be answered, and no review stored', async () => {
    expect(await stored()).toEqual({ verdict: null, reviews: 0 });
  });
  then('no assignment and no check should be left', async () => {
    expect(await deleting).toEqual({ reviewerIds: [], groupIds: [] });
    expect(await repos.reviewAssignments.findAll()).toEqual([]);
    expect(await testDatabase().db.$count(reviewAssignmentChecksTable)).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'review-assignments.lock.db.feature'))], [steps]);
