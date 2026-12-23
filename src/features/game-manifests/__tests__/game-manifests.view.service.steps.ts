import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { featurePath } from '@test/support/test-app';
import type { StoredGameManifest } from '../game-manifests.repository';
import type { GameManifest, GameManifestEntry } from '../game-manifests.types';
import { viewGameManifest } from '../game-manifests.view';
import { entryOf, inputsOf, list, packRecord } from './game-manifests.test-data';

type Row = Record<string, string>;

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let packs: ContentItemRecord[] = [];
  let stored: StoredGameManifest;
  let view: GameManifest;

  const game = (key: string): GameManifestEntry => {
    const found = view.entries.find((entry) => entry.appKey === key);
    if (!found) throw new Error(`No game "${key}"`);
    return found;
  };

  given(/^(?:only )?the packs:$/, (rows: Row[]) => {
    packs = rows.map(packRecord);
  });

  given('the Swahili manifest holds:', (rows: Row[]) => {
    stored = {
      manifest: {
        id: 'm-sw',
        purpose: 'language',
        state: 'production',
        langCode: 'sw',
        name: 'Swahili',
        description: '',
        version: 7,
        createdAt: new Date('2026-12-16T09:00:00.000Z'),
        createdBy: 'system',
        updatedAt: new Date('2026-12-16T10:42:00.000Z'),
        updatedBy: 'editor@curiouslearning.org',
      },
      entries: rows.filter((row) => (row['appKey'] ?? '') !== '').map((row, index) => entryOf('m-sw', 'sw', row, index)),
    };
  });

  and(/^a pack "(.*)" of "(.*)" v(\d+) is uploaded$/, (kind: string, engine: string, version: string) => {
    packs.push(packRecord({ kind, engine, version }));
  });

  when('the manifest is viewed', () => {
    view = viewGameManifest(stored, inputsOf(packs));
  });

  then(/^the games should be "(.*)"$/, (keys: string) => {
    expect(view.entries.map((entry) => entry.appKey)).toEqual(list(keys));
  });

  and(
    /^the part "(.*)" of "(.*)" should pin (?:"(.*)" v(\d+) (ready|not ready)|nothing), the newest "(.*)" v(\d+), (newer available|not newer)$/,
    (kind: string, key: string, id: string | undefined, version: string | undefined, ready: string | undefined, newestId: string, newestVersion: string, newer: string) => {
      expect(game(key).packs.find((pack) => pack.kind === kind)).toEqual({
        kind,
        pinned: id === undefined ? null : { id, version: Number(version), ready: ready === 'ready' },
        newest: { id: newestId, version: Number(newestVersion) },
        newerAvailable: newer === 'newer available',
      });
    },
  );

  and(/^the parts of "(.*)" should be "(.*)"$/, (key: string, kinds: string) => {
    expect(game(key).packs.map((pack) => pack.kind)).toEqual(list(kinds));
  });

  and(/^the game "(.*)" should match:$/, (key: string, json: string) => {
    expect(game(key)).toMatchObject(JSON.parse(json) as object);
  });

  and(/^the summary should count (\d+) games?, (\d+) visible and (\d+) with problems$/, (count: string, visible: string, problems: string) => {
    expect({ entryCount: view.entryCount, visibleCount: view.visibleCount, problemCount: view.problemCount }).toEqual({
      entryCount: Number(count),
      visibleCount: Number(visible),
      problemCount: Number(problems),
    });
    expect(view).toMatchObject({ id: 'm-sw', version: 7, updatedAt: '2026-12-16T10:42:00.000Z', updatedBy: 'editor@curiouslearning.org' });
  });

  then(/^the available games should be "(.*)"$/, (keys: string) => {
    expect(view.available.map((game) => game.appKey)).toEqual(list(keys));
  });

  and(/^the available game "(.*)" should match:$/, (key: string, json: string) => {
    expect(view.available.find((game) => game.appKey === key)).toMatchObject(JSON.parse(json) as object);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.view.service.feature'))], [steps]);
