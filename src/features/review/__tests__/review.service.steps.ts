import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { CurrentUser } from '@/shared/auth/auth';
import { createReviewService, type ReviewProjection } from '../review.service';
import type { ReviewAssetType } from '../review.types';

const REVIEWER: CurrentUser = { id: 'r', email: 'reviewer@example.org', role: 'asset-reviewer', credential: 'session' };
const BASE = 'https://cms';

const codes = (list: string): string[] => (list === '' ? [] : list.split(', '));

/** Like the public projections games get, with more than a reviewer is shown. */
const PROJECTIONS: Record<string, ReviewProjection & Record<string, unknown>> = {
  'word:w1': { type: 'word', id: 'w1', text: 'chat', audioUrl: `${BASE}/w1`, segments: [], usedByApps: ['ftm'], updatedBy: 'staff@example.org' },
  'grapheme:g1': {
    type: 'grapheme',
    id: 'g1',
    text: 'c',
    imageUrl: `${BASE}/g1`,
    sounds: [
      { phoneme: { label: 'k' }, audioUrl: `${BASE}/s1` },
      { phoneme: { label: 's' }, audioUrl: null },
    ],
  },
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let known: string[] = [];
  let mine: string[] = [];
  let active = true;
  let live: unknown;
  let answer: unknown;
  let error: unknown;

  beforeEach(() => {
    active = true;
    live = undefined;
  });

  const service = createReviewService({
    languagesOf: () => Promise.resolve(mine),
    languages: () => Promise.resolve(known.map((code) => ({ code, displayName: code.toUpperCase() }))),
    // The second item was deleted between the list and its projection: it is left out.
    assetPage: ({ type }) => Promise.resolve({ items: [{ id: type === 'word' ? 'w1' : 'g1' }, { id: 'gone' }], total: 2 }),
    project: (_language, refs) =>
      Promise.resolve(
        new Map(
          refs.map(({ type, id }): [string, { projection: ReviewProjection } | { problem: string }] => {
            const projection = PROJECTIONS[`${type}:${id}`];
            return [`${type}:${id}`, projection ? { projection } : { problem: 'not-found' }];
          }),
        ),
      ),
    isActive: () => Promise.resolve(active),
    liveLanguageFile: () => Promise.resolve(live),
    packVersion: (id) => Promise.resolve({ e3: 3, l7: 7 }[id] ?? null),
  });

  given(/^the CMS has the languages "(.*)"$/, (list: string) => {
    known = codes(list);
  });

  given(/^the language is "(.*)"$/, (status: string) => {
    active = status === 'active';
  });

  given('the live revision holds this file of the language:', (json: string) => {
    live = JSON.parse(json);
  });

  given('the live revision holds no file of the language', () => {
    live = undefined;
  });

  given(/^the reviewer covers "(.*)"$/, (list: string) => {
    mine = codes(list);
  });

  when(/^they ask for the (word|grapheme|game)s of "(.*)"$/, async (what: string, language: string) => {
    answer = undefined;
    error = await captureError(async () => {
      answer =
        what === 'game'
          ? await service.games(REVIEWER, language)
          : await service.assets(REVIEWER, { language, type: what as ReviewAssetType, limit: 50, offset: 0 }, BASE);
    });
  });

  then(/^their languages should be "(.*)"$/, async (list: string) => {
    expect((await service.languages(REVIEWER)).map(({ code }) => code)).toEqual(codes(list));
  });

  then('it should be answered', () => {
    expect(error).toBeUndefined();
    expect(answer).toBeDefined();
  });

  then(/^it should be refused with "(.*)"$/, (message: string) => {
    expectErrorNamed(error, 'ForbiddenError');
    expect((error as Error).message).toBe(message);
  });

  then(/^it should fail as a server error mentioning "(.*)"$/, (text: string) => {
    expectErrorNamed(error, 'Error');
    expect((error as Error).message).toContain(text);
  });

  then('the assets should be:', (json: string) => {
    expect(answer).toEqual({ items: JSON.parse(json) as unknown, total: 2, limit: 50, offset: 0 });
  });

  then('the games should be:', (json: string) => {
    expect(answer).toEqual(JSON.parse(json));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'review.service.feature'))], [steps]);
