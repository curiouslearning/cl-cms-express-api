import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import { featurePath } from '@test/support/test-app';
import { assemblePublishedApps } from '../language-apps.assemble';
import { createLanguageAppsBuilder } from '../language-apps.builder';
import { loadLanguageAppsInputs, type LanguageAppsDeps, type LanguageAppsInputs } from '../language-apps.inputs';
import { createMockLanguageAppOverridesRepository } from '../language-apps.repository.mock';
import type { LanguageAppList, PublishedManifest } from '../language-apps.types';

type TestDeps = Required<LanguageAppsDeps>;

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/** Each language's (empty) language manifest, as the game-manifests feature's `publishedManifests` answers. */
const manifestOf = (langCode: string): PublishedManifest => ({ langCode, id: `m-${langCode}`, version: 1, state: 'production', entries: [] });

const snapshot = async (deps: TestDeps): Promise<unknown> => ({
  items: await deps.contentItems.findAll(),
  engines: await deps.engines.findAll(),
  cores: await deps.engines.findCores(),
  overrides: await deps.overrides.findByLanguages(),
});

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let deps: TestDeps;
  let inputs: LanguageAppsInputs;
  let built: LanguageAppList;
  let before: unknown;
  let reads = 0;
  let builtAll: LanguageAppList[] = [];
  let manifestReads = 0;
  let overrideReads = 0;
  const builder = () =>
    createLanguageAppsBuilder({
      ...deps,
      manifests: (codes) => {
        manifestReads += 1;
        return Promise.resolve(codes.map(manifestOf));
      },
    });

  given('the seeded mock repositories', async () => {
    deps = {
      contentItems: createMockContentItemsRepository(),
      engines: createMockEnginesRepository(),
      overrides: createMockLanguageAppOverridesRepository(),
    };
    before = await snapshot(deps);
  });

  when(/^the inputs of "(.*)" are loaded$/, async (codes: string) => {
    inputs = await loadLanguageAppsInputs(deps, list(codes));
  });

  when('the inputs of every language are loaded', async () => {
    inputs = await loadLanguageAppsInputs(deps);
  });

  then(/^the language packs should all be in "(.*)"$/, (codes: string) => {
    expect([...new Set(inputs.langPacks.map((item) => item.langCode))].sort()).toEqual(list(codes));
    expect(inputs.langPacks.every((item) => item.kind === 'lang')).toBe(true);
  });

  and(/^the overrides should be "(.*)"$/, (keys: string) => {
    expect(inputs.overrides.map((row) => `${row.langCode}/${row.appKey}`)).toEqual(list(keys));
  });

  and('every engine pack, book pack, engine and book should be there', async () => {
    expect(inputs.enginePacks).toEqual(await deps.contentItems.findAll({ kind: 'engine' }));
    expect(inputs.corePacks).toEqual(await deps.contentItems.findAll({ kind: 'core' }));
    expect(inputs.engines).toEqual(await deps.engines.findAll());
    expect(inputs.cores).toEqual(await deps.engines.findCores());
  });

  when(/^the list of "(.*)" is built$/, async (code: string) => {
    built = await builder().build(code);
  });

  then(/^it should equal assembling the loaded inputs of "(.*)" with its language manifest$/, async (code: string) => {
    expect(built).toEqual(assemblePublishedApps(await loadLanguageAppsInputs(deps, [code]), code, manifestOf(code)));
    expect(built.apps.length).toBeGreaterThan(0);
  });

  given('the content-item reads are counted', () => {
    const findAll = deps.contentItems.findAll.bind(deps.contentItems);
    reads = 0;
    deps = {
      ...deps,
      contentItems: {
        findAll: (filter) => {
          reads += 1;
          return findAll(filter);
        },
      },
    };
  });

  given('the override reads are counted', () => {
    const findByLanguages = deps.overrides.findByLanguages.bind(deps.overrides);
    overrideReads = 0;
    deps = {
      ...deps,
      overrides: {
        findByLanguages: (codes) => {
          overrideReads += 1;
          return findByLanguages(codes);
        },
      },
    };
  });

  then(/^the override rows should have been read (\d+) times$/, (n: string) => {
    expect(overrideReads).toBe(Number(n));
  });

  when(/^the lists of "(.*)" are built together$/, async (codes: string) => {
    manifestReads = 0;
    builtAll = await builder().buildAll(list(codes));
  });

  then(/^the content items should have been read (\d+) times$/, (n: string) => {
    expect(reads).toBe(Number(n));
  });

  and('the language manifests should have been read once', () => {
    expect(manifestReads).toBe(1);
  });

  and(/^the lists should be for "(.*)", each equal to building it alone$/, async (codes: string) => {
    expect(builtAll.map((built) => built.langCode)).toEqual(list(codes));
    for (const [i, code] of list(codes).entries()) expect(builtAll[i]).toEqual(await builder().build(code));
  });

  and('the repositories should hold what they held before', async () => {
    expect(await snapshot(deps)).toEqual(before);
  });

  and(/^the override "(.*)" should still be stored$/, async (key: string) => {
    expect((await deps.overrides.findByLanguages()).map((row) => `${row.langCode}/${row.appKey}`)).toContain(key);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'language-apps.load.service.feature'))], [steps]);
