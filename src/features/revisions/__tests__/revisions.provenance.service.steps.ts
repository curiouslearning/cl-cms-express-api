import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createShippedVersionReader, type ShippedVersion } from '../revisions.provenance';
import type { RevisionRecord } from '../revisions.repository';
import { createMockRevisionsRepository } from '../revisions.repository.mock';
import type { RevisionProvenance } from '../revisions.types';

const AT = new Date('2026-12-30T09:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then }) => {
  let games: { app: string; pack: string; keys: string[] }[];
  let unrecorded: string | undefined;
  let recorded: boolean;
  let answer: ShippedVersion | undefined;

  const add = (app: string, pack: string, keys: string): void => {
    games.push({ app, pack, keys: keys.split(' ').filter((key) => key !== '') });
  };
  const revision = (): RevisionRecord => {
    const provenance: RevisionProvenance = {
      langCode: 'en',
      snapshotId: 's1',
      apps: games.filter((game) => game.app !== unrecorded).map((game) => ({ appId: game.app, keys: game.keys })),
      assets: [...new Set(games.flatMap((game) => game.keys))].sort().map((key) => ({ key, review: { state: 'notReviewed', changedSince: false }, recordings: [] })),
    };
    return {
      number: 1,
      state: 'published',
      startedBy: 'editor@curiouslearning.org',
      bucket: 'memory',
      startedAt: AT,
      finishedAt: AT,
      files: [
        { path: 'static/v2/languages/en.json', json: { langCode: 'en', apps: games.map((game) => ({ id: game.app, packs: [{ id: game.pack }] })) } },
        { path: 'static/v2/index.json', json: { languages: [] } },
      ],
      summary: null,
      warnings: [],
      error: null,
      rollbackOf: null,
      manifests: null,
      provenance: recorded ? [provenance] : null,
    };
  };

  given(/^revision 1 shipped, in "en", the game "(.*)" with the pack "(.*)", using "(.*)"$/, (app: string, pack: string, keys: string) => {
    games = [];
    unrecorded = undefined;
    recorded = true;
    add(app, pack, keys);
  });
  given(/^also the game "(.*)" with the pack "(.*)", using "(.*)"$/, add);
  given(/^what "(.*)" uses was not recorded$/, (app: string) => {
    unrecorded = app;
  });
  given('the revision has no provenance', () => {
    recorded = false;
  });
  when(/^the pack "(.*)" is asked for$/, async (pack: string) => {
    answer = await createShippedVersionReader(createMockRevisionsRepository([revision()]))(pack);
  });
  then(/^it should have shipped in "en" with the games "([^"]*)", made from (?:the snapshot "(.*)"|no snapshot) with "([^"]*)"$/, (apps: string, snapshotId: string | undefined, keys: string) => {
    expect(answer).toMatchObject({ revision: 1, live: true, publishedAt: AT.toISOString() });
    const [language, ...others] = answer?.languages ?? [];
    expect(others).toEqual([]);
    expect(language).toMatchObject({ langCode: 'en', apps: apps.split(', '), record: { snapshotId: snapshotId ?? null } });
    expect(language?.record?.assets.map((asset) => asset.key).join(' ')).toBe(keys);
  });
  then(/^it should have shipped in "en" with the games "([^"]*)", not recorded$/, (apps: string) => {
    expect(answer?.languages).toEqual([{ langCode: 'en', apps: apps.split(', '), record: null }]);
  });
  then('no revision should be found', () => {
    expect(answer).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.provenance.service.feature'))], [steps]);
