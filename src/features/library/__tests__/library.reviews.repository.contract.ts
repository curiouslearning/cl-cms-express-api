import type { StepDefinitions } from 'jest-cucumber';
import type { UnitOfWork } from '@/shared/data/unit-of-work';
import type { NewReview, ReviewRecord, ReviewsRepository, ReviewState } from '../library.reviews.repository';

const ALL = { limit: 200, offset: 0 };
const AT = new Date('2026-12-29T09:00:00.000Z');

/** The live assets the scenarios review, by language. */
export const CONTRACT_ASSETS = { en: ['w1', 'w2', 'w3', ...Array.from({ length: 20 }, (_, i) => `a${String(i)}`)], fr: ['f1'] };

/** The contract every review repository must pass (library.reviews.repository.feature); the factory's assets are `CONTRACT_ASSETS`. */
export const reviewsContract =
  (factory: () => Promise<{ repository: ReviewsRepository; unitOfWork: UnitOfWork; retire: (assetId: string) => Promise<void> }>): StepDefinitions =>
  ({ given, when, then }) => {
    let repo: ReviewsRepository;
    let unitOfWork: UnitOfWork;
    let retire: (assetId: string) => Promise<void>;
    let n = 0;

    const entry = (assetId: string, state: string | null, more: Partial<NewReview> = {}): NewReview => ({
      id: `r-${String(++n)}`,
      assetId,
      languageCode: 'en',
      audioVersionId: null,
      state: state as ReviewState | null,
      comment: `comment ${String(n)}`,
      contentFingerprint: `fp-${assetId}`,
      via: 'session',
      createdAt: () => AT,
      createdBy: 'ed@example.org',
      ...more,
    });
    const states = (list: string): ReviewState[] => list.split(', ') as ReviewState[];
    const report = (result: Awaited<ReturnType<ReviewsRepository['add']>>): string => (result.outcome === 'refused' ? `refused ${result.state}` : result.outcome);

    const named = (rows: readonly ReviewRecord[]): string => rows.map((row) => [row.audioVersionId, row.state ?? 'comment'].filter(Boolean).join(' ')).join(', ');

    given('an empty review repository', async () => {
      ({ repository: repo, unitOfWork, retire } = await factory());
      n = 0;
    });

    when(/^"([^"]*)" is set to "([^"]*)"$/, async (asset: string, state: string) => {
      await repo.add(entry(asset, state));
    });
    when(/^"([^"]*)" of "([^"]*)" is set to "([^"]*)"$/, async (asset: string, languageCode: string, state: string) => {
      await repo.add(entry(asset, state, { languageCode }));
    });
    when(/^the recording "([^"]*)" of "([^"]*)" is set to "([^"]*)"$/, async (audioVersionId: string, asset: string, state: string) => {
      await repo.add(entry(asset, state, { audioVersionId }));
    });
    when(/^"([^"]*)" is set to "([^"]*)" in a unit that (fails|finishes)$/, async (asset: string, state: string, end: string) => {
      const run = unitOfWork.run(async (unit) => {
        expect(report(await repo.add(entry(asset, state), [], unit))).toBe('added');
        if (end === 'fails') throw new Error('the unit failed');
      });
      if (end === 'fails') await expect(run).rejects.toThrow('the unit failed');
      else await run;
    });
    when(/^the asset "([^"]*)" is deleted$/, (asset: string) => retire(asset));
    when(/^"([^"]*)" is only commented on$/, async (asset: string) => {
      await repo.add(entry(asset, null));
    });
    when(/^"([^"]*)" is set to "([^"]*)" (\d+) times at once, by a clock that moves on at each reading$/, async (asset: string, state: string, times: string) => {
      let readings = 0;
      const createdAt = (): Date => new Date(AT.getTime() + readings++);
      await Promise.all(Array.from({ length: Number(times) }, () => repo.add(entry(asset, state, { createdAt }))));
    });
    when(/^(\d+) assets are set to "([^"]*)" while each is set to "([^"]*)" unless it is "([^"]*)"$/, async (count: string, state: string, other: string, unless: string) => {
      for (let i = 0; i < Number(count); i += 1) await Promise.all([repo.add(entry(`a${String(i)}`, state)), repo.add(entry(`a${String(i)}`, other), states(unless))]);
    });

    when(/^a recording of each of the (\d+) assets is set to "([^"]*)" while it is set to "([^"]*)" unless it is "([^"]*)"$/, async (count: string, state: string, other: string, unless: string) => {
      for (let i = 0; i < Number(count); i += 1) {
        const recording = { audioVersionId: `v${String(i)}` };
        await Promise.all([repo.add(entry(`a${String(i)}`, state, recording)), repo.add(entry(`a${String(i)}`, other, recording), states(unless))]);
      }
    });
    then(/^the current state of each recording should be "([^"]*)"$/, async (state: string) => {
      const current = await Promise.all(Array.from({ length: 20 }, (_, i) => repo.currentOf(`a${String(i)}`)));
      expect(current.flat().filter((review) => review.audioVersionId !== null).map((review) => review.state)).toEqual(Array.from({ length: 20 }, () => state));
    });

    then(/^the entries of "([^"]*)" should be "([^"]*)"$/, async (asset: string, expected: string) => {
      const rows = (await repo.listFor(asset, ALL)).items;
      expect(named(rows)).toBe(expected);
    });
    then(/^the entries of "([^"]*)" from (\d+), at most (\d+), should be "([^"]*)" of (\d+)$/, async (asset: string, offset: string, limit: string, expected: string, total: string) => {
      const page = await repo.listFor(asset, { limit: Number(limit), offset: Number(offset) });
      expect({ entries: named(page.items), total: page.total }).toEqual({ entries: expected, total: Number(total) });
    });
    then(/^the first entry of "([^"]*)" should be found as it was stored$/, async (asset: string) => {
      const [row] = (await repo.listFor(asset, ALL)).items;
      n = 3;
      expect(row).toEqual({ ...entry(asset, 'nativeReviewed'), createdAt: AT, seq: expect.any(Number) as number });
    });
    then(/^the current states of "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, expected: string) => {
      const current = await repo.currentByLanguage(languageCode);
      expect([...current].map(([asset, review]) => `${asset} ${review.state}`).join(', ')).toBe(expected);
    });
    then(/^the current states of the recordings of "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, expected: string) => {
      const current = await repo.currentRecordingsByLanguage(languageCode);
      expect([...current].map(([version, review]) => `${version} ${review.state}`).sort().join(', ')).toBe(expected);
    });
    then(/^a current state of "([^"]*)" or of the asset "([^"]*)" should hold only what a list needs$/, async (languageCode: string, asset: string) => {
      const expected = { assetId: asset, audioVersionId: null, state: 'nativeReviewed', contentFingerprint: `fp-${asset}`, createdAt: AT };
      expect((await repo.currentByLanguage(languageCode)).get(asset)).toEqual(expected);
      expect((await repo.currentOf(asset)).find((review) => review.audioVersionId === null)).toEqual(expected);
    });
    then(/^the times of the entries of "([^"]*)" should follow their order$/, async (asset: string) => {
      const times = (await repo.listFor(asset, ALL)).items.map((row) => row.createdAt.getTime());
      expect(times).toHaveLength(20);
      expect(times).toEqual([...times].sort((x, y) => y - x));
      expect(new Set(times).size).toBe(20);
    });
    then(/^the current states of the asset "([^"]*)" should be "([^"]*)"$/, async (asset: string, expected: string) => {
      const current = await repo.currentOf(asset);
      expect(current.map((review) => `${review.audioVersionId ?? review.assetId} ${review.state}`).sort().join(', ')).toBe(expected);
    });
    then(/^setting "([^"]*)" to "([^"]*)" unless it is "([^"]*)" should report "([^"]*)"$/, async (asset: string, state: string, unless: string, expected: string) => {
      expect(report(await repo.add(entry(asset, state), states(unless)))).toBe(expected);
    });
    then(/^setting the recording "([^"]*)" of "([^"]*)" to "([^"]*)" unless it is "([^"]*)" should report "([^"]*)"$/, async (audioVersionId: string, asset: string, state: string, unless: string, expected: string) => {
      expect(report(await repo.add(entry(asset, state, { audioVersionId }), states(unless)))).toBe(expected);
    });
    then(/^the current state of each should be "([^"]*)"$/, async (state: string) => {
      const current = [...(await repo.currentByLanguage('en')).values()];
      expect(current).toHaveLength(20);
      expect(new Set(current.map((review) => review.state))).toEqual(new Set([state]));
    });
  };
