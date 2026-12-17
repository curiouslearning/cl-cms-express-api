import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import {
  createGameManifestsService,
  createMockGameManifestsRepository,
  ensureLanguageManifests,
  type GameManifestsRepository,
  type GameManifestsService,
} from '@/features/game-manifests';
import { createLogger } from '@/shared/http/logging';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { assembleLanguageApps } from '../language-apps.assemble';
import { createLanguageAppsBuilder } from '../language-apps.builder';
import { loadLanguageAppsInputs } from '../language-apps.inputs';
import { createLanguageAppOverridesService, type LanguageAppOverridesService } from '../language-apps.overrides';
import type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from '../language-apps.repository';
import { createMockLanguageAppOverridesRepository } from '../language-apps.repository.mock';
import type { AppState, LanguageApp, LanguageAppList } from '../language-apps.types';

const LANGUAGES = new Set(['en', 'es', 'fr', 'sw']);
const at = (time: string): Date => new Date(`2026-11-25T${time}:00.000Z`);
const split = (key: string): [string, string] => {
  const slash = key.indexOf('/');
  return [key.slice(0, slash), key.slice(slash + 1)];
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let overrides: LanguageAppOverridesRepository;
  let service: LanguageAppOverridesService;
  let answer: LanguageAppList | undefined;
  let raised: unknown;
  let manifests: GameManifestsRepository | undefined;
  let gameManifests: GameManifestsService | undefined;
  let inputsDeps: Parameters<typeof loadLanguageAppsInputs>[0];

  const app = (key: string, code: string): LanguageApp => {
    expect(answer?.langCode).toBe(code);
    const found = answer?.apps.find((candidate) => candidate.appKey === key);
    if (!found) throw new Error(`No app ${key} in the answer`);
    return found;
  };
  const row = async (key: string): Promise<LanguageAppOverrideRecord | undefined> => overrides.find(...split(key));

  given('the mock content and no override', () => {
    overrides = createMockLanguageAppOverridesRepository([]);
    const contentItems = createMockContentItemsRepository();
    const engines = createMockEnginesRepository();
    inputsDeps = { contentItems, engines, overrides };
    service = createLanguageAppOverridesService({
      repository: overrides,
      builder: createLanguageAppsBuilder(inputsDeps),
      languageExists: (code) => Promise.resolve(LANGUAGES.has(code)),
      now: () => at('12:00'),
    });
    answer = undefined;
    raised = undefined;
    manifests = undefined;
    gameManifests = undefined;
  });

  // #121 T022: the language manifests, made from the lists as the change-over does, wired in as in src/app.ts.
  given('the changes also go to the language manifests', async () => {
    const repository = createMockGameManifestsRepository({ manifests: [], entries: [] });
    const language = (code: string) => Promise.resolve(LANGUAGES.has(code) ? { code, displayName: code.toUpperCase(), status: 'active' } : undefined);
    await ensureLanguageManifests({
      repository,
      languages: () => Promise.resolve([...LANGUAGES].map((code) => ({ code, displayName: code.toUpperCase() }))),
      slots: (codes) => loadLanguageAppsInputs(inputsDeps, codes),
      logger: createLogger({ level: 'error', write: () => undefined }),
      now: () => at('08:00'),
    });
    let ids = 0;
    const manifestService = createGameManifestsService({
      repository,
      language,
      slots: (codes) => loadLanguageAppsInputs(inputsDeps, codes),
      findItem: (id) => inputsDeps.contentItems.findAll({}).then((items) => items.find((item) => item.id === id)),
      now: () => at('12:00'),
      newId: () => `m-new-${String((ids += 1))}`,
    });
    manifests = repository;
    gameManifests = manifestService;
    service = createLanguageAppOverridesService({
      repository: overrides,
      builder: createLanguageAppsBuilder(inputsDeps),
      languageExists: (code) => Promise.resolve(LANGUAGES.has(code)),
      now: () => at('12:00'),
      manifest: {
        change: (code, by, edit) => manifestService.changeLanguageEntries(code, by, edit),
        previousList: (code) => createLanguageAppsBuilder(inputsDeps).build(code),
      },
    });
  });

  given(/^the language manifest of "(.*)" is gone$/, async (code: string) => {
    await manifests?.deleteByLanguage(code);
  });

  const languageManifest = async (code: string) => {
    if (!gameManifests) throw new Error('No language manifests in this scenario');
    return gameManifests.getLanguage(code);
  };

  then(/^the language manifest of "(.*)" should list "(.*)" at version (\d+), by "(.*)"$/, async (code: string, games: string, version: string, by: string) => {
    expect(raised).toBeUndefined();
    const read = await languageManifest(code);
    const shown = read.entries.map((entry) => {
      const notes = [...(entry.isDefaultTitle ? [] : [entry.title]), ...(entry.enabled ? [] : ['off'])];
      return notes.length === 0 ? entry.appKey : `${entry.appKey} (${notes.join(', ')})`;
    });
    expect({ games: shown, version: read.version, by: read.updatedBy }).toEqual({ games: games.split(', '), version: Number(version), by });
  });

  then(/^the game "(.*)" of the language manifest of "(.*)" should pin the newest version of each part$/, async (key: string, code: string) => {
    const entry = (await languageManifest(code)).entries.find((candidate) => candidate.appKey === key);
    expect(entry?.packs.map((pack) => pack.pinned?.id ?? null)).toEqual(entry?.packs.map((pack) => pack.newest?.id ?? null));
  });

  then(/^the previous image should list the apps of "(.*)" as the language manifest does$/, async (code: string) => {
    const previous = assembleLanguageApps(await loadLanguageAppsInputs(inputsDeps, [code]), code).apps.filter((candidate) => candidate.state !== 'removed');
    const read = await languageManifest(code);
    expect(previous.map((candidate) => [candidate.appKey, candidate.title, candidate.state])).toEqual(
      read.entries.map((entry) => [entry.appKey, entry.title, entry.enabled ? 'on' : 'off']),
    );
  });

  given(
    /^the override "(.*)" is state "(.*)", (?:title "(.*)"|no title), (?:order (\d+)|no order)(?: at (\S+))?$/,
    async (key: string, state: string, title: string | undefined, order: string | undefined, time: string | undefined) => {
      const [langCode, appKey] = split(key);
      await overrides.put({
        langCode,
        appKey,
        state: state as AppState,
        title: title ?? null,
        sortOrder: order === undefined ? null : Number(order),
        updatedBy: 'editor@curiouslearning.org',
        updatedAt: at(time ?? '09:00'),
      });
    },
  );

  const attempt = async (fn: () => Promise<LanguageAppList | undefined>): Promise<void> => {
    raised = undefined;
    try {
      answer = await fn();
    } catch (error: unknown) {
      raised = error;
    }
  };

  when(/^"(.*)" sets "(.*)" in "(.*)" to "(.*)"$/, (by: string, key: string, code: string, state: string) =>
    attempt(() => service.setState(code, key, state as AppState, by)),
  );
  when(/^"(.*)" titles "(.*)" in "(.*)" "(.*)"$/, (by: string, key: string, code: string, title: string) =>
    attempt(() => service.setTitle(code, key, title, by)),
  );
  when(/^"(.*)" clears the title of "(.*)" in "(.*)"$/, (by: string, key: string, code: string) =>
    attempt(() => service.setTitle(code, key, null, by)),
  );
  when(/^"(.*)" orders "(.*)" as "(.*)"$/, (by: string, code: string, keys: string) =>
    attempt(() => service.setOrder(code, keys.split(', '), by)),
  );
  when(/^"(.*)" in "(.*)" is reset(?: by "(.*)")?$/, (key: string, code: string, by: string | undefined) =>
    attempt(async () => {
      await service.reset(code, key, by ?? 'editor@curiouslearning.org');
      return undefined;
    }),
  );

  then(/^listing the apps of "(.*)" should raise a (\w+)$/, async (code: string, name: string) => {
    expectErrorNamed(await captureError(() => service.list(code)), name);
  });
  then(/^setting "(.*)" in "(.*)" to "(.*)" should raise a (\w+)$/, async (key: string, code: string, state: string, name: string) => {
    expectErrorNamed(await captureError(() => service.setState(code, key, state as AppState, 'editor@curiouslearning.org')), name);
  });
  then(/^titling "(.*)" in "(.*)" "(.*)" should raise a (\w+)$/, async (key: string, code: string, title: string, name: string) => {
    expectErrorNamed(await captureError(() => service.setTitle(code, key, title, 'editor@curiouslearning.org')), name);
  });
  then(/^ordering "(.*)" as "(.*)" should raise a (\w+)$/, async (code: string, keys: string, name: string) => {
    expectErrorNamed(await captureError(() => service.setOrder(code, keys.split(', '), 'editor@curiouslearning.org')), name);
  });
  then(/^resetting "(.*)" in "(.*)" should raise a (\w+)$/, async (key: string, code: string, name: string) => {
    expectErrorNamed(await captureError(() => service.reset(code, key, 'editor@curiouslearning.org')), name);
  });

  then(/^the answer should list "(.*)" in "(.*)" as "(.*)"$/, (key: string, code: string, state: string) => {
    expect(raised).toBeUndefined();
    expect(app(key, code).state).toBe(state);
  });
  then(/^the answer should list "(.*)" in "(.*)" titled "(.*)"$/, (key: string, code: string, title: string) => {
    expect(app(key, code)).toMatchObject({ title, isDefaultTitle: false });
  });
  then(/^the answer should list "(.*)" in "(.*)" with its default title$/, (key: string, code: string) => {
    const found = app(key, code);
    expect(found.isDefaultTitle).toBe(true);
    expect(found.title).toBe(found.defaultTitle);
  });
  then(/^the answer should list the apps of "(.*)" as "(.*)"$/, (code: string, keys: string) => {
    expect(answer?.langCode).toBe(code);
    expect(answer?.apps.map((candidate) => candidate.appKey)).toEqual(keys.split(', '));
  });

  then(
    /^the override "(.*)" should be state "(.*)", (?:title "(.*)"|no title), (?:order (\d+)|no order), by "(.*)" at (\S+)$/,
    async (key: string, state: string, title: string | undefined, order: string | undefined, by: string, time: string) => {
      expect(raised).toBeUndefined();
      const [langCode, appKey] = split(key);
      expect(await row(key)).toEqual({
        langCode,
        appKey,
        state,
        title: title ?? null,
        sortOrder: order === undefined ? null : Number(order),
        updatedBy: by,
        updatedAt: at(time),
      });
    },
  );
  then(/^there should be no override "(.*)"$/, async (key: string) => {
    expect(raised).toBeUndefined();
    expect(await row(key)).toBeUndefined();
  });
  then(/^there should still be no override "(.*)"$/, async (key: string) => {
    expect(await row(key)).toBeUndefined();
  });
  then(/^the override "(.*)" should have been written at (\S+)$/, async (key: string, time: string) => {
    expect(raised).toBeUndefined();
    expect((await row(key))?.updatedAt).toEqual(at(time));
  });
  then(/^the override "(.*)" should still have order (\d+)$/, async (key: string, order: string) => {
    expect((await row(key))?.sortOrder).toBe(Number(order));
  });
  then(/^a (\w+) should have been raised naming "(.*)"$/, (name: string, problem: string) => {
    expectErrorNamed(raised, name);
    const details = (raised as { details?: { message: string }[] }).details ?? [];
    expect(details.map((issue) => issue.message)).toContain(problem);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'language-apps.overrides.service.feature'))], [steps]);
