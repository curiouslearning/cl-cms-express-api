import type { StepDefinitions } from 'jest-cucumber';
import type { UnitOfWork } from '@/shared/data/unit-of-work';
import type { CheckAnswer, CheckRecord, NewAssignment, NewCheck, ReviewAssignmentsRepository } from '../review-assignments.repository';
import type { Verdict } from '../review-assignments.types';

const AT = new Date('2026-12-30T09:00:00.000Z');
const LATER = new Date('2026-12-30T10:00:00.000Z');
const BY = 'ed@example.org';

/** The language the scenarios find deleted. */
export const GONE = 'gone';

export type ReviewAssignmentsFactory = () => Promise<{ repository: ReviewAssignmentsRepository; unitOfWork: UnitOfWork }>;

const assignmentOf = (id: string, reviewerId: string, languageCode: string): NewAssignment => ({
  id,
  kind: 'asset',
  languageCode,
  title: `Title of ${id}`,
  checklist: 'text-audio',
  reviewerId,
  dueOn: '2027-01-15',
  createdAt: AT,
  createdBy: BY,
});

/** "w1, w1/-, g1/s1" as checks: assets numbered as they come, and each asset's checks. */
const checksOf = (assignmentId: string, list: string): NewCheck[] => {
  const assets: string[] = [];
  const places = new Map<string, number>();
  return list.split(', ').map((name) => {
    const [assetId = '', sound] = name.split('/');
    if (!assets.includes(assetId)) assets.push(assetId);
    const place = places.get(assetId) ?? 0;
    places.set(assetId, place + 1);
    return {
      id: `${assignmentId}:${name}`,
      position: assets.indexOf(assetId) + 1,
      place,
      assetId,
      assetType: assetId.startsWith('g') ? 'grapheme' : 'word',
      subject: sound === undefined ? 'text' : 'recording',
      soundId: sound === undefined || sound === '-' ? null : sound,
    };
  });
};
const nameOf = ({ assetId, subject, soundId }: CheckRecord): string => (subject === 'text' ? assetId : `${assetId}/${soundId ?? '-'}`);

/** The contract every ReviewAssignmentsRepository implementation must pass (review-assignments.repository.feature). */
export const reviewAssignmentsContract =
  (factory: ReviewAssignmentsFactory): StepDefinitions =>
  ({ given, when, then }) => {
    let repo: ReviewAssignmentsRepository;
    let unitOfWork: UnitOfWork;
    let outcome: string;
    let lastAnswer: CheckAnswer | undefined;

    given('a review assignment repository, and the language "gone" that was deleted', async () => {
      ({ repository: repo, unitOfWork } = await factory());
      outcome = '';
      lastAnswer = undefined;
    });

    given(/^"([^"]*)" is assigned to "([^"]*)" in "([^"]*)" with the checks "([^"]*)"$/, async (id: string, reviewer: string, language: string, checks: string) => {
      const list = checksOf(id, checks);
      // Stored in another order than they are read in.
      outcome = await repo.insert(assignmentOf(id, reviewer, language), [...list].reverse());
    });
    when(/^"([^"]*)" is assigned to "([^"]*)" in "([^"]*)" with (\d+) checks$/, async (id: string, reviewer: string, language: string, count: string) => {
      outcome = await repo.insert(assignmentOf(id, reviewer, language), checksOf(id, Array.from({ length: Number(count) }, (_, i) => `w${String(i)}`).join(', ')));
    });

    const answer = async (assignmentId: string, checkId: string, reviewerId: string, verdict: string, { fails = false, readOpen = false } = {}): Promise<void> => {
      const seen = readOpen ? undefined : (await repo.checksOf(assignmentId)).find(({ id }) => id === checkId);
      const given: CheckAnswer = {
        assignmentId,
        checkId,
        reviewerId,
        verdict: verdict as Verdict,
        comment: `${verdict} by ${reviewerId}`,
        audioVersionId: checkId.includes('/') ? 'v1' : null,
        answeredAt: LATER,
        answeredBy: `${reviewerId}@example.org`,
        seenAt: seen?.answeredAt ?? null,
      };
      lastAnswer = given;
      const run = unitOfWork.run(async (unit) => {
        outcome = await repo.answer(given, unit);
        if (fails) throw new Error('the unit failed');
      });
      if (fails) await expect(run).rejects.toThrow('the unit failed');
      else await run;
    };
    when(/^"([^"]*)" answers "([^"]*)" of "([^"]*)" with "([^"]*)"$/, (reviewer: string, check: string, id: string, verdict: string) => answer(id, `${id}:${check}`, reviewer, verdict));
    when(/^"([^"]*)" answers "([^"]*)" of "([^"]*)" with "([^"]*)" in a unit that fails$/, (reviewer: string, check: string, id: string, verdict: string) =>
      answer(id, `${id}:${check}`, reviewer, verdict, { fails: true }),
    );
    when(/^"([^"]*)" answers "([^"]*)" of "([^"]*)" with "([^"]*)", having read it while it was open$/, (reviewer: string, check: string, id: string, verdict: string) =>
      answer(id, `${id}:${check}`, reviewer, verdict, { readOpen: true }),
    );
    when(/^"([^"]*)" answers the check "([^"]*)" of "([^"]*)" as one of "([^"]*)"$/, (reviewer: string, check: string, owner: string, id: string) => answer(id, `${owner}:${check}`, reviewer, 'ok'));

    when(/^the reviewer of "([^"]*)" is changed to "([^"]*)"$/, async (id: string, reviewerId: string) => {
      outcome = await repo.update(id, { reviewerId });
    });
    when(/^"([^"]*)" is cancelled$/, async (id: string) => {
      outcome = await repo.update(id, { cancelledAt: LATER, cancelledBy: BY });
    });

    then(/^it should report "([^"]*)"$/, (expected: string) => {
      expect(outcome).toBe(expected);
    });
    then(/^the assignment "([^"]*)" should be found as it was stored$/, async (id: string) => {
      expect((await repo.findById(id))?.assignment).toEqual({ ...assignmentOf(id, 'ann', 'sw'), cancelledAt: null, cancelledBy: null, seq: expect.any(Number) as number });
    });
    then(/^there should be no assignment "([^"]*)", and no checks of it$/, async (id: string) => {
      expect(await repo.findById(id)).toBeUndefined();
      expect(await repo.checksOf(id)).toEqual([]);
    });
    then(/^the checks of "([^"]*)" should be "([^"]*)"$/, async (id: string, expected: string) => {
      const checks = await repo.checksOf(id);
      expect(checks.map(nameOf).join(', ')).toBe(expected);
      expect(checks).toEqual(checksOf(id, expected).map((check) => ({ ...check, assignmentId: id, verdict: null, comment: null, audioVersionId: null, answeredAt: null, answeredBy: null })));
    });
    then(/^the assignments(?: of "([^"]*)")?(?: in "([^"]*)")? should be "([^"]*)"$/, async (reviewerId: string | undefined, languageCode: string | undefined, expected: string) => {
      const found = await repo.findAll({ reviewerId: reviewerId ?? undefined, languageCode: languageCode ?? undefined });
      expect(found.map(({ assignment }) => assignment.id).join(', ')).toBe(expected);
    });
    then(/^the progress of "([^"]*)" should be (\d+) of (\d+), (\d+) with a problem$/, async (id: string, done: string, items: string, problems: string) => {
      const expected = { items: Number(items), done: Number(done), problems: Number(problems) };
      expect((await repo.findById(id))?.progress).toEqual(expected);
      expect((await repo.findAll()).find(({ assignment }) => assignment.id === id)?.progress).toEqual(expected);
    });

    const check = async (id: string, name: string): Promise<CheckRecord | undefined> => (await repo.checksOf(id)).find((row) => nameOf(row) === name);
    then(/^the check "([^"]*)" of "([^"]*)" should hold that answer$/, async (name: string, id: string) => {
      const { verdict, comment, audioVersionId, answeredAt, answeredBy } = lastAnswer ?? {};
      expect(await check(id, name)).toMatchObject({ verdict, comment, audioVersionId, answeredAt, answeredBy });
    });
    then(/^the check "([^"]*)" of "([^"]*)" should be answered "([^"]*)"$/, async (name: string, id: string, verdict: string) => {
      expect(await check(id, name)).toMatchObject({ verdict, comment: `${verdict} by ann`, answeredAt: LATER });
    });
    then(/^the check "([^"]*)" of "([^"]*)" should be open$/, async (name: string, id: string) => {
      expect(await check(id, name)).toMatchObject({ verdict: null, comment: null, audioVersionId: null, answeredAt: null, answeredBy: null });
    });
    then(/^the assignment "([^"]*)" should be cancelled by "([^"]*)", its reviewer still "([^"]*)"$/, async (id: string, cancelledBy: string, reviewerId: string) => {
      expect((await repo.findById(id))?.assignment).toMatchObject({ cancelledAt: LATER, cancelledBy, reviewerId });
    });
  };
