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
  let manifestState: 'development' | 'qa' | 'production' | null = 'production';
  let answer: unknown;
  let error: unknown;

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
    games: () =>
      Promise.resolve({
        active,
        manifestState,
        apps: [
          { appKey: 'ftm', title: 'Feed The Monster', visible: true, state: 'on', packs: [{ kind: 'engine', id: 'p1', version: 3, size: 1 }], problems: [] },
          { appKey: 'crwp:the-cat', title: 'The Cat', visible: false, state: 'off', packs: [], problems: [] },
          { appKey: 'crwp:the-dog', title: 'The Dog', visible: false, state: 'on', packs: [], problems: [{ code: 'pinned-version-missing', kind: 'lang', itemId: 'p9' }] },
        ],
      }),
  });

  given(/^the CMS has the languages "(.*)"$/, (list: string) => {
    known = codes(list);
  });

  given(/^the language is "(.*)" and its manifest is "(development|qa|production|missing)"$/, (status: string, state: 'development' | 'qa' | 'production' | 'missing') => {
    active = status === 'active';
    manifestState = state === 'missing' ? null : state;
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

  then('the assets should be:', (json: string) => {
    expect(answer).toEqual({ items: JSON.parse(json) as unknown, total: 2, limit: 50, offset: 0 });
  });

  then('the games should be:', (json: string) => {
    expect(answer).toEqual(JSON.parse(json));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'review.service.feature'))], [steps]);
