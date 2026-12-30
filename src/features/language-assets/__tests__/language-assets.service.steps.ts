import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { LanguageApp, LanguageAppList } from '@/features/language-apps';
import type { AssetCheck } from '@/features/requirements';
import type { GameAssetType } from '@/shared/data/asset-registry';
import { NotFoundError } from '@/shared/http/errors';
import { featurePath } from '@test/support/test-app';
import { createLanguageAssetsService, type LanguageAssetsService } from '../language-assets.service';
import type { FileBytes, ReferencedAssetRef } from '../language-assets.service';
import type { AppAssetCheck, DetailedAppCheck, LanguageAssets, LanguageAssetSet } from '../language-assets.types';

type CheckedRule = AssetCheck['rules'][number];

/** `ftm` or `crwp:the-cat` as a spec 029 app of English (only the fields this feature reads). */
const appOf = (appKey: string, visible: boolean): LanguageApp => {
  const [engineSlug = '', bookSlug = null] = appKey.split(':');
  return { appKey, appId: `${appKey}::en`, engineSlug, bookSlug, title: appKey, visible } as LanguageApp;
};

const listOf = (spec: string): string[] => (spec === '' ? [] : spec.split(',').map((part) => part.trim()));

const steps: StepDefinitions = ({ given, when, then }) => {
  let apps: LanguageApp[] = [];
  let matches = new Map<string, Map<GameAssetType, string[]>>();
  let unrecorded = new Set<string>();
  let failures = new Map<string, Error>();
  let referenced: ReferencedAssetRef[] = [];
  let files = new Map<string, FileBytes>();
  let unlisted = new Set<string>();
  let opens: string[] = [];
  let readers: unknown[] = [];
  let status: 'active' | 'draft' = 'active';
  let result: LanguageAssets | undefined;
  let set: LanguageAssetSet | undefined;
  let one: AppAssetCheck | undefined;
  let many: DetailedAppCheck[] | undefined;
  let error: unknown;

  const ruleOf = (assetType: GameAssetType, keys: string[]): CheckedRule => {
    const failing = keys.filter((key) => unrecorded.has(key));
    return {
      key: assetType,
      label: assetType,
      assetType,
      needed: keys.length,
      allMustPass: true,
      matching: keys.length,
      passing: keys.length - failing.length,
      short: failing.length,
      status: failing.length > 0 ? 'blocking' : 'complete',
      failures: failing.map((key) => ({ id: `id-${key}`, key, text: key, failed: [{ type: 'audioRequired', severity: 'blocking', measured: null }] })),
      origin: 'engine',
      replaces: false,
      note: null,
      matched: keys.map((key) => ({ id: `id-${key}`, key })),
      rule: { key: assetType, label: assetType, assetType, filter: { tag: `${assetType}-tag` }, minCount: keys.length, validations: [{ type: 'maxTextLength', severity: 'blocking', max: 8 }] },
    };
  };

  const service = (): LanguageAssetsService =>
    createLanguageAssetsService({
      language: (code) =>
        Promise.resolve(
          code === 'en'
            ? { code, status, displayName: 'English', displayNameNative: 'English', languageInEnglishName: 'English', script: 'Latin', direction: 'ltr' as const }
            : undefined,
        ),
      apps: { build: (langCode) => Promise.resolve<LanguageAppList>({ langCode, apps, visibleCount: apps.filter((app) => app.visible).length }) },
      checkApp: ({ engineSlug, coreSlug }, languageCode, opened) => {
        readers.push(opened);
        const key = coreSlug === null ? engineSlug : `${engineSlug}:${coreSlug}`;
        const failure = failures.get(key);
        if (failure) return Promise.reject(failure);
        const rules = [...(matches.get(key) ?? new Map<GameAssetType, string[]>())].map(([type, keys]) => ruleOf(type, keys));
        const status = rules.length === 0 ? 'no-requirements' : rules.some((rule) => rule.status === 'blocking') ? 'blocking' : 'complete';
        return Promise.resolve<AssetCheck>({ engineSlug, coreSlug, languageCode, engineList: null, coreList: null, status, rules });
      },
      gameplayApp: (engineSlug) => Promise.resolve(`app-${engineSlug}`),
      library: {
        open: (language) => {
          opens.push(language);
          return Promise.resolve(handle);
        },
      },
    });

  /** The one opened library: the referenced items, and every named item's files (none unless a step says so). */
  const handle = {
    list: ({ type, offset, limit }: { type: string; offset: number; limit: number }) => {
      const items = referenced
        .filter((asset) => asset.type === type)
        .map((asset) => ({ ...asset, id: asset.key, text: asset.key, audioState: 'linked' as const }));
      return Promise.resolve({ items: items.slice(offset, offset + limit), total: items.length });
    },
    wordSegments: () => new Map<string, number>(),
    // Every item the steps name has files, except those the library no longer lists.
    files: () => {
      const keys = [...[...matches.values()].flatMap((byType) => [...byType.values()].flat()), ...referenced.map((asset) => asset.key)];
      return new Map(keys.filter((key) => !unlisted.has(key)).map((key) => [key, files.get(key) ?? { bytes: 0, unknown: 0 }]));
    },
  };

  const workOut = async (code: string) => {
    result = undefined;
    error = undefined;
    try {
      result = await service().get(code);
    } catch (caught) {
      error = caught;
    }
  };

  given(
    /^English has the visible apps "(.+)" and "(.+)", and the hidden app "(.+)"$/,
    (first: string, second: string, hidden: string) => {
      apps = [appOf(first, true), appOf(second, true), appOf(hidden, false)];
      matches = new Map();
      unrecorded = new Set();
      failures = new Map();
      referenced = [];
      files = new Map();
      unlisted = new Set();
      opens = [];
      readers = [];
      status = 'active';
    },
  );

  given(/^"(.+)" matches the (\w+) items "(.*)"$/, (app: string, type: GameAssetType, keys: string) => {
    const byType = matches.get(app) ?? new Map<GameAssetType, string[]>();
    byType.set(type, listOf(keys));
    matches.set(app, byType);
  });

  given(/^"(.+)" has no recording$/, (key: string) => {
    unrecorded.add(key);
  });

  given(/^a live content document of English points at the (\w+) items "(.*)"$/, (type: GameAssetType, keys: string) => {
    referenced.push(...listOf(keys).map((key) => ({ key, type, usedByApps: [{ appId: 'app-other' }] })));
  });

  given(/^a live content document of the app linked to "(.*)" points at the (\w+) items "(.*)"$/, (engine: string, type: GameAssetType, keys: string) => {
    referenced.push(...listOf(keys).map((key) => ({ key, type, usedByApps: [{ appId: `app-${engine}` }] })));
  });

  given(/^a live content document of English points at (\d+) (\w+) items$/, (count: string, type: GameAssetType) => {
    for (let i = 0; i < Number(count); i += 1) referenced.push({ key: `en.${type}.w${String(i).padStart(4, '0')}`, type, usedByApps: [{ appId: 'app-other' }] });
  });

  given(/^the files of "(.+)" are (\d+) bytes$/, (key: string, bytes: string) => {
    files.set(key, { bytes: Number(bytes), unknown: 0 });
  });

  given(/^the files of "(.+)" are (\d+) bytes and (\d+) files? of unknown size$/, (key: string, bytes: string, unknown: string) => {
    files.set(key, { bytes: Number(bytes), unknown: Number(unknown) });
  });

  given(/^the library lists no files for "(.+)"$/, (key: string) => {
    unlisted.add(key);
  });

  given('English is a draft', () => {
    status = 'draft';
  });

  given(/^the check of "(.+)" fails with "(.*)"$/, (app: string, message: string) => {
    failures.set(app, new NotFoundError(message));
  });

  given(/^the check of "(.+)" breaks with "(.*)"$/, (app: string, message: string) => {
    failures.set(app, new Error(message));
  });

  when('the English asset set is worked out', () => workOut('en'));

  when('the asset set of an app list of English is worked out', async () => {
    set = await service().forList({ langCode: 'en', apps, visibleCount: apps.filter((app) => app.visible).length });
  });
  then(/^"([^"]*)" should use "([^"]*)"$/, (appId: string, keys: string) => {
    expect(set?.uses.find((use) => use.appId === appId)?.keys).toEqual(listOf(keys));
  });
  then(/^it should not be said what "([^"]*)" uses$/, (appId: string) => {
    expect(set?.uses.map((use) => use.appId)).not.toContain(appId);
  });
  then('the answer should not say what each app uses', () => {
    expect(result).toBeDefined();
    expect(result).not.toHaveProperty('uses');
  });

  when(/^the check of the app "(.+)" alone is worked out in English$/, async (appKey: string) => {
    one = undefined;
    error = undefined;
    const app = apps.find((entry) => entry.appKey === appKey);
    if (app === undefined) throw new Error(`No app ${appKey} in the background`);
    try {
      one = await service().checkOne(app, 'en');
    } catch (caught) {
      error = caught;
    }
  });

  when(/^the checks of the apps "(.*)" are worked out (together in English|in English from an opened library)$/, async (keys: string, how: string) => {
    many = undefined;
    error = undefined;
    const chosen = listOf(keys).map((appKey) => {
      const app = apps.find((entry) => entry.appKey === appKey);
      if (app === undefined) throw new Error(`No app ${appKey} in the background`);
      return app;
    });
    try {
      many = await service().checkMany(chosen, 'en', how.endsWith('opened library') ? handle : undefined);
    } catch (caught) {
      error = caught;
    }
  });

  then(/^those checks should be "(.*)"$/, (expected: string) => {
    expect(many?.map((check) => `${check.appId} ${check.status}`).join(', ')).toBe(expected);
  });

  then(/^the check of "(.+)" among them should have the message "(.*)"$/, (appId: string, message: string) => {
    expect(many?.find((check) => check.appId === appId)).toMatchObject({ status: 'check-failed', message, rules: [] });
  });

  then(/^the word rule among them should count the tag "(.+)", check a longest text of (\d+) and ask every item to pass$/, (tag: string, max: string) => {
    expect(many?.[0]?.rules).toMatchObject([
      { key: 'word', allMustPass: true, filter: { tag }, validations: [{ type: 'maxTextLength', severity: 'blocking', max: Number(max) }] },
    ]);
  });

  then("that check's rules should not say what they count or check", () => {
    expect(one?.rules).toHaveLength(1);
    expect(one?.rules[0]).not.toHaveProperty('allMustPass');
    expect(one?.rules[0]).not.toHaveProperty('filter');
    expect(one?.rules[0]).not.toHaveProperty('validations');
  });

  then('the library should not have been opened', () => {
    expect(opens).toEqual([]);
  });

  then(/^every one of the (\d+) checks should have read the opened library$/, (count: string) => {
    expect(readers).toHaveLength(Number(count));
    expect(readers.every((reader) => reader === handle)).toBe(true);
  });

  then(/^that check should be "(.+)" for "(.+)", with "(.+)" failing "(\w+)"$/, (status: string, appId: string, key: string, type: string) => {
    expect(one).toMatchObject({ appId, status, message: null });
    expect(one?.rules.flatMap((rule) => rule.failing)).toEqual([{ key, text: key, failed: [{ type, severity: 'blocking', measured: null }] }]);
  });

  then(/^that check should be "check-failed" with the message "(.*)"$/, (message: string) => {
    expect(one).toMatchObject({ status: 'check-failed', message, rules: [] });
  });

  when(/^the asset set of "(.*)" is worked out$/, (code: string) => workOut(code));

  then(/^the assets should be "(.*)"$/, (expected: string) => {
    expect(result?.assets.map((asset) => `${asset.key} ${asset.type}`).join(', ')).toBe(expected);
  });

  then(/^the sizes should be "(.*)"$/, (expected: string) => {
    expect(result?.assets.map((asset) => `${asset.key} ${asset.size === null ? 'unknown' : String(asset.size)}`).join(', ')).toBe(expected);
  });

  then(/^the estimate should be (\d+) bytes with (\d+) unknown sizes?$/, (bytes: string, unknown: string) => {
    expect(result?.estimate).toMatchObject({ bytes: Number(bytes), unknownSizes: Number(unknown) });
  });

  then('the estimate should say what it leaves out', () => {
    expect(result?.estimate.note).toContain('language packs');
  });

  then(/^the set should hold (\d+) assets$/, (count: string) => {
    expect(result?.assets).toHaveLength(Number(count));
  });

  then(/^the apps checked should be "(.*)"$/, (expected: string) => {
    expect(result?.apps.map((app) => app.appId).join(', ')).toBe(expected);
  });

  then(/^the check of "(.+)" should be "(.+)", with "(.+)" failing "(\w+)"$/, (appId: string, status: string, key: string, type: string) => {
    const app = result?.apps.find((entry) => entry.appId === appId);
    expect(app?.status).toBe(status);
    const failing = app?.rules.flatMap((rule) => rule.failing) ?? [];
    expect(failing).toEqual([{ key, text: key, failed: [{ type, severity: 'blocking', measured: null }] }]);
  });

  then(/^the check of "(.+)" should be "([\w-]+)"$/, (appId: string, status: string) => {
    expect(result?.apps.find((entry) => entry.appId === appId)).toMatchObject({ status, message: null });
  });

  then(/^the check of "(.+)" should be "check-failed" with the message "(.*)"$/, (appId: string, message: string) => {
    expect(result?.apps.find((entry) => entry.appId === appId)).toMatchObject({ status: 'check-failed', message, rules: [] });
  });

  then(/^the library should have been opened once, for "(.*)"$/, (code: string) => {
    expect(opens).toEqual([code]);
  });

  then("every app's check should have read the opened library", () => {
    expect(readers).toHaveLength(2);
    expect(readers.every((reader) => reader === handle)).toBe(true);
  });

  then('it should say Publish ships the language', () => {
    expect(result?.published).toBe(true);
  });

  then("it should say Publish doesn't ship the language", () => {
    expect(result?.published).toBe(false);
  });

  then(/^it should fail with "(.*)"$/, (message: string) => {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'language-assets.service.feature'))], [steps]);
