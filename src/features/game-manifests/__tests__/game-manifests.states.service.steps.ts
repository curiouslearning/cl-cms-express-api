import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { AppError, ServiceUnavailableError } from '@/shared/http/errors';
import { featurePath } from '@test/support/test-app';
import type { GameManifestsRepository } from '../game-manifests.repository';
import { createMockGameManifestsRepository } from '../game-manifests.repository.mock';
import type { QaLocation } from '../game-manifests.qa';
import { createGameManifestsService, type GameManifestsService } from '../game-manifests.service';
import type { GameManifest, GameManifestCheck, GameManifestState, ManifestActor, ManifestStateChange } from '../game-manifests.types';
import { entryOf, inputsOf, list, packRecord } from './game-manifests.test-data';

const NOW = new Date('2026-12-19T11:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: GameManifestsRepository;
  let service: GameManifestsService;
  let packs: ContentItemRecord[];
  let checks: Map<string, GameManifestCheck['status']>;
  let checkBroken: boolean;
  let clockBroken: boolean;
  let qaCalls: string[];
  let qaWriteFails: boolean;
  let qaBreaks: string | undefined;
  let removeFails: boolean;
  let indexFails: boolean;
  let changes: ManifestStateChange[];
  let warnings: string[];
  let answer: GameManifest | undefined;
  let raised: unknown;

  const qa: QaLocation = {
    write: async (stored) => {
      if (qaWriteFails) throw new ServiceUnavailableError('The QA location could not be written: bucket down. Try again later');
      if (qaBreaks !== undefined) throw new Error(qaBreaks);
      qaCalls.push(`write ${stored.manifest.id} (${stored.manifest.state})`);
      await Promise.resolve();
    },
    remove: async (id) => {
      if (removeFails) throw new ServiceUnavailableError('The QA location could not be cleared: bucket down. Try again later');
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
      now: () => {
        if (clockBroken) throw new Error('clock broken');
        return NOW;
      },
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
    clockBroken = false;
    qaCalls = [];
    qaWriteFails = false;
    qaBreaks = undefined;
    removeFails = false;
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

  given(/^the manifest "(.*)" is in "(.*)" at version (\d+)$/, async (id: string, state: string, version: string) => {
    await repository.write(id, (current) =>
      Promise.resolve({ manifest: { ...current.manifest, state: state as GameManifestState, version: Number(version) }, entries: current.entries }),
    );
  });

  given('the QA location fails to write', () => {
    qaWriteFails = true;
  });

  given(/^the QA location breaks unexpectedly with "(.*)"$/, (message: string) => {
    qaBreaks = message;
  });

  given('the QA location fails to remove files', () => {
    removeFails = true;
  });

  given('the QA index fails to be rewritten', () => {
    indexFails = true;
  });

  /** A person: editor@… acts as u-editor. */
  const person = (email: string): ManifestActor => ({ userId: `u-${email.split('@')[0] ?? ''}`, email });

  when(/^"(.*)" promotes "([^"]*)"$/, (by: string, id: string) => attempt(() => service.promote(id, undefined, person(by))));

  when(/^"(.*)" promotes "([^"]*)" based on version (\d+)$/, (by: string, id: string, version: string) =>
    attempt(() => service.promote(id, Number(version), person(by))),
  );

  when(/^"(.*)" moves "(.*)" back$/, (by: string, id: string) => attempt(() => service.demote(id, undefined, person(by))));

  given('the clock breaks', () => {
    clockBroken = true;
  });

  given('the manifests cannot be read', () => {
    repository.findById = () => Promise.reject(new Error('database unreachable'));
  });

  when(/^a token of "(.*)" is refused to (promote|move-back) "(.*)"$/, (owner: string, action: string, id: string) =>
    service.tokenRefused(action as 'promote' | 'move-back', id, person(owner)),
  );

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
          `${change.manifestId} ${change.langCode} ${change.purpose} v${String(change.version)}: ${change.from} to ${change.to}, ${change.action}, ` +
          `${change.outcome}${change.reason === null ? '' : ` ${change.reason.code}`}, ` +
          `by ${change.actor.email}${'userId' in change.actor ? ` (${change.actor.userId})` : ''} at ${change.at.toISOString().slice(11, 16)}`,
      ),
    ).toEqual(text === '' ? [] : text.split('; '));
  });

  and(/^the last state change's reason should be "(.*)"$/, (text: string) => {
    const reason = changes.at(-1)?.reason;
    expect(reason === null || reason === undefined ? '' : `${reason.code}: ${reason.message}`).toBe(text);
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

  // T005: every write of a manifest.
  when(/^"(.*)" tries to (.+) "(.*)"$/, async (by: string, change: string, id: string) => {
    const run = async (): Promise<unknown> => {
      if (change === 'rename') return service.update(id, { name: 'Renamed' }, by);
      if (change === 'describe') return service.update(id, { description: 'New words' }, by);
      if (change === 'reorder') return service.order(id, ['crwp:the-cat', 'ftm'], undefined, by);
      if (change === 'delete') return service.remove(id, undefined);
      const key = /"(.*?)"/u.exec(change)?.[1] ?? '';
      if (change.startsWith('add ')) return service.addEntry(id, key, undefined, by);
      if (change.startsWith('switch ')) return service.changeEntry(id, key, { enabled: false }, undefined, by);
      if (change.startsWith('retitle ')) return service.changeEntry(id, key, { title: 'Monster' }, undefined, by);
      if (change.startsWith('remove ')) return service.removeEntry(id, key, undefined, by);
      if (change.startsWith('pin ')) return service.pin(id, 'ftm', 'lang', 'lang-ftm-sw-v1', undefined, by);
      throw new Error(`Unknown change "${change}"`);
    };
    raised = undefined;
    try {
      await run();
    } catch (error: unknown) {
      raised = error;
    }
  });

  given(/^the language manifest "(.*)" of "(.*)" in "(.*)" holding "(.*)"$/, async (id: string, code: string, state: string, keys: string) => {
    const at = new Date('2026-12-18T10:00:00.000Z');
    await repository.insert({
      manifest: { id, purpose: 'language', state: state as GameManifestState, langCode: code, name: 'Swahili', description: '', version: 1, createdAt: at, createdBy: 'system', updatedAt: at, updatedBy: 'system' },
      entries: list(keys).map((key, index) => entryOf(id, code, { appKey: key }, index)),
    });
  });

  when(/^the Apps tab of "(.*)" switches "(.*)" off$/, async (code: string, key: string) => {
    raised = undefined;
    try {
      await service.changeLanguageEntries(code, 'editor@curiouslearning.org', (entries) => entries.map((entry) => (entry.appKey === key ? { ...entry, enabled: false } : entry)));
    } catch (error: unknown) {
      raised = error;
    }
  });

  when(/^"(.*)" publishes "(.*)"$/, async (by: string, refs: string) => {
    const manifests = list(refs).map((ref) => {
      const [manifestId = '', version = 'v1'] = ref.split(' ');
      return { langCode: 'sw', manifestId, version: Number(version.slice(1)) };
    });
    await service.markPublished(manifests, by);
  });

  then(/^the stored manifest "(.*)" should be in the state "(.*)" at version (\d+)$/, async (id: string, state: string, version: string) => {
    expect(await repository.findById(id)).toMatchObject({ state, version: Number(version) });
  });

  and(/^a warning "(.*)" should have been logged$/, (message: string) => {
    expect(warnings).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.states.service.feature'))], [steps]);
