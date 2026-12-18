import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { AppError, ServiceUnavailableError } from '@/shared/http/errors';
import { featurePath } from '@test/support/test-app';
import type { GameManifestsRepository } from '../game-manifests.repository';
import { createMockGameManifestsRepository } from '../game-manifests.repository.mock';
import type { QaLocation } from '../game-manifests.qa';
import { createGameManifestsService, type GameManifestsService } from '../game-manifests.service';
import type { GameManifest, GameManifestCheck, GameManifestState, ManifestStateChange } from '../game-manifests.types';
import { entryOf, inputsOf, list, packRecord } from './game-manifests.test-data';

const NOW = new Date('2026-12-19T11:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: GameManifestsRepository;
  let service: GameManifestsService;
  let packs: ContentItemRecord[];
  let checks: Map<string, GameManifestCheck['status']>;
  let checkBroken: boolean;
  let qaCalls: string[];
  let qaWriteFails: boolean;
  let indexFails: boolean;
  let changes: ManifestStateChange[];
  let warnings: string[];
  let answer: GameManifest | undefined;
  let raised: unknown;

  const qa: QaLocation = {
    write: async (stored) => {
      if (qaWriteFails) throw new ServiceUnavailableError('The QA location could not be written: bucket down. Try again later');
      qaCalls.push(`write ${stored.manifest.id} (${stored.manifest.state})`);
      await Promise.resolve();
    },
    remove: async (id) => {
      qaCalls.push(`remove ${id}`);
      await Promise.resolve();
    },
    refreshIndex: async () => {
      if (indexFails) throw new ServiceUnavailableError('The QA location could not be written: bucket down. Try again later');
      qaCalls.push('index');
      await Promise.resolve();
    },
  };

  const build = (): void => {
    service = createGameManifestsService({
      repository,
      language: (code) => Promise.resolve(code === 'sw' ? { code, displayName: 'Swahili', status: 'active' } : undefined),
      slots: () => Promise.resolve(inputsOf(packs)),
      findItem: (id) => Promise.resolve(packs.find((item) => item.id === id)),
      checkApps: (apps) => {
        if (checkBroken) return Promise.reject(new Error('library unreachable'));
        return Promise.resolve(apps.map((app): GameManifestCheck => ({ status: checks.get(app.appKey) ?? 'complete', message: null })));
      },
      qa,
      onStateChange: (change) => {
        changes.push(change);
      },
      logger: { warn: (message) => warnings.push(message) },
      now: () => NOW,
    });
  };

  const attempt = async (run: () => Promise<GameManifest>): Promise<void> => {
    answer = undefined;
    raised = undefined;
    try {
      answer = await run();
    } catch (error: unknown) {
      raised = error;
    }
  };

  const setState = async (id: string, state: GameManifestState): Promise<void> => {
    await repository.write(id, (current) => Promise.resolve({ manifest: { ...current.manifest, state }, entries: current.entries }));
  };

  given(/^the language "(.*)" with the ready packs of Feed The Monster and The Cat$/, (lang: string) => {
    packs = [
      { kind: 'engine', engine: 'ftm', version: '1' },
      { kind: 'lang', engine: 'ftm', lang, version: '1' },
      { kind: 'engine', engine: 'crwp', version: '1' },
      { kind: 'core', engine: 'crwp', book: 'the-cat', version: '1' },
      { kind: 'lang', engine: 'crwp', book: 'the-cat', lang, version: '1' },
    ].map((row) => packRecord(row));
    repository = createMockGameManifestsRepository({ manifests: [], entries: [] });
    checks = new Map();
    checkBroken = false;
    qaCalls = [];
    qaWriteFails = false;
    indexFails = false;
    changes = [];
    warnings = [];
    build();
  });

  and(/^the manifest "(.*)", a study of "(.*)" in "(.*)" at version (\d+), holding "(.*)"$/, async (id: string, code: string, state: string, version: string, keys: string) => {
    const at = new Date('2026-12-18T10:00:00.000Z');
    await repository.insert({
      manifest: { id, purpose: 'study', state: state as GameManifestState, langCode: code, name: 'Reading study', description: '', version: Number(version), createdAt: at, createdBy: 'e@x', updatedAt: at, updatedBy: 'e@x' },
      entries: list(keys).map((key, index) => entryOf(id, code, { appKey: key }, index)),
    });
  });

  given(/^the asset check of "(.*)" is "(.*)" and of "(.*)" "(.*)"$/, (a: string, statusA: string, b: string, statusB: string) => {
    checks = new Map([
      [a, statusA as GameManifestCheck['status']],
      [b, statusB as GameManifestCheck['status']],
    ]);
  });

  given('the asset check itself breaks', () => {
    checkBroken = true;
  });

  given(/^the game "(.*)" of "(.*)" is off$/, async (key: string, id: string) => {
    await repository.write(id, (current) =>
      Promise.resolve({ manifest: current.manifest, entries: current.entries.map((entry) => (entry.appKey === key ? { ...entry, enabled: false } : entry)) }),
    );
  });

  given(/^the manifest "(.*)" is in "(.*)"$/, (id: string, state: string) => setState(id, state as GameManifestState));

  given('the QA location fails to write', () => {
    qaWriteFails = true;
  });

  given('the QA index fails to be rewritten', () => {
    indexFails = true;
  });

  when(/^"(.*)" promotes "([^"]*)"$/, (by: string, id: string) => attempt(() => service.promote(id, undefined, by)));

  when(/^"(.*)" promotes "([^"]*)" based on version (\d+)$/, (by: string, id: string, version: string) => attempt(() => service.promote(id, Number(version), by)));

  when(/^"(.*)" moves "(.*)" back$/, (by: string, id: string) => attempt(() => service.demote(id, undefined, by)));

  then(/^the answer should be "(.*)" in the state "(.*)" at version (\d+)$/, (id: string, state: string, version: string) => {
    expect(raised).toBeUndefined();
    expect(answer).toMatchObject({ id, state, version: Number(version) });
  });

  and(/^the stored manifest "(.*)" should be in the state "(.*)"$/, async (id: string, state: string) => {
    expect((await repository.findById(id))?.state).toBe(state);
  });

  and(/^the QA location should have done "(.*)"$/, (calls: string) => {
    expect(qaCalls).toEqual(list(calls));
  });

  and(/^the state changes should be "(.*)"$/, (text: string) => {
    expect(
      changes.map(
        (change) =>
          `${change.manifestId} ${change.langCode} ${change.purpose} v${String(change.version)}: ${change.from} to ${change.to}, ${change.action}, by ${change.by} at ${change.at.toISOString().slice(11, 16)}`,
      ),
    ).toEqual(text === '' ? [] : text.split('; '));
  });

  then(/^the conflict "(.*)" should name "(.*)"$/, (code: string, games: string) => {
    expect(raised).toMatchObject({ status: 409, code });
    const named = ((raised as AppError).details as { games: { appKey: string; status: string }[] }).games;
    expect(named.map((game) => `${game.appKey} ${game.status}`)).toEqual(list(games));
  });

  then(/^the (conflict|refusal|error) "(.*)" should be raised$/, (kind: string, code: string) => {
    expect(raised).toBeInstanceOf(AppError);
    expect(raised).toMatchObject({ code, ...(kind === 'conflict' ? { status: 409 } : kind === 'refusal' ? { status: 422 } : {}) });
  });

  and(/^a warning "(.*)" should have been logged$/, (message: string) => {
    expect(warnings).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.states.service.feature'))], [steps]);
