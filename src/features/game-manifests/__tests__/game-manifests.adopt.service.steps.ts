import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import { assembleLanguageApps, assemblePublishedApps, type LanguageAppList, type LanguageAppOverrideRecord, type LanguageAppsInputs } from '@/features/language-apps';
import { generateV2Files, type V2Files } from '@/features/v2-publish';
import { createLogger } from '@/shared/http/logging';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { ensureLanguageManifests } from '../game-manifests.adopt';
import type { GameManifestsRepository } from '../game-manifests.repository';
import { createMockGameManifestsRepository } from '../game-manifests.repository.mock';
import type { GameManifest } from '../game-manifests.types';
import { viewGameManifest } from '../game-manifests.view';
import { cell, inputsOf, list, packRecord } from './game-manifests.test-data';

type Row = Record<string, string>;

const NOW = new Date('2026-12-17T08:00:00.000Z');

/** An active language as the generator reads it. */
const languageRow = (code: string) => ({
  code,
  status: 'active' as const,
  displayName: code.toUpperCase(),
  displayNameNative: code,
  languageInEnglishName: code.toUpperCase(),
  script: 'Latin' as const,
  direction: 'ltr' as const,
});

/** The v2 files of one publish from these app lists (the generator Publish and the preview call). */
const filesOf = (lists: readonly LanguageAppList[]): V2Files =>
  generateV2Files({
    revision: 1,
    publishedAt: '2026-12-17T08:00:00.000Z',
    languages: lists.map((apps) => ({ language: languageRow(apps.langCode), apps })),
  });

/** A small seeded random source (mulberry32), so a failing set can be found again. */
const random = (seed: number) => {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** One generated set: packs of two engines, three books (one without a book record), three languages, and overrides. */
const generatedSet = (seed: number): { codes: string[]; inputs: LanguageAppsInputs } => {
  const next = random(seed);
  const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)] as T;
  const codes = ['sw', 'en', 'ha'];
  const packs: ContentItemRecord[] = [];
  const versionsOf = (): number[] => [...new Set(Array.from({ length: Math.floor(next() * 4) }, () => 1 + Math.floor(next() * 9)))];
  const add = (kind: string, engine: string, book: string, lang: string): void => {
    for (const version of versionsOf()) {
      packs.push(packRecord({ kind, engine, book, lang, version: String(version), ready: next() < 0.85 ? 'yes' : 'no', icon: next() < 0.9 ? 'yes' : 'no' }));
    }
  };
  add('engine', 'ftm', '', '');
  add('engine', 'crwp', '', '');
  for (const book of ['the-cat', 'the-dog', 'the-bird']) add('core', 'crwp', book, '');
  for (const code of codes) {
    add('lang', 'ftm', '', code);
    add('lang', 'ghost', '', code);
    for (const book of ['the-cat', 'the-dog', 'the-bird']) add('lang', 'crwp', book, code);
  }
  const keys = ['ftm', 'ghost', 'crwp:the-cat', 'crwp:the-dog', 'crwp:the-bird'];
  const rows: LanguageAppOverrideRecord[] = [];
  for (const code of codes) {
    for (const key of keys) {
      if (next() < 0.5) continue;
      rows.push({
        langCode: code,
        appKey: key,
        state: pick(['on', 'on', 'off', 'removed'] as const),
        title: pick([null, null, '  ', 'Zebra', 'apple', 'The Cat']),
        sortOrder: pick([null, null, 1, 2, 3, 3]),
        updatedBy: 'editor@curiouslearning.org',
        updatedAt: NOW,
      });
    }
  }
  return { codes, inputs: { ...inputsOf(packs), overrides: rows } };
};

/** Old: the app lists Publish generated from before the change-over. New: the lists from the manifests it made. */
const compareFiles = async (codes: readonly string[], given: LanguageAppsInputs): Promise<{ before: V2Files; after: V2Files }> => {
  // The v2 schema wants a real SHA-256 for an icon.
  const inputs = { ...given, langPacks: given.langPacks.map((item) => (item.iconSha256 === null ? item : { ...item, iconSha256: 'a'.repeat(64) })) };
  const before = filesOf(codes.map((code) => assembleLanguageApps(inputs, code)));
  const store = createMockGameManifestsRepository({ manifests: [], entries: [] });
  await ensureLanguageManifests({
    repository: store,
    languages: () => Promise.resolve(codes.map((code) => ({ code, displayName: code }))),
    slots: () => Promise.resolve(inputs),
    logger: createLogger({ level: 'error', write: () => undefined }),
    now: () => NOW,
  });
  const lists = await Promise.all(
    codes.map(async (code) => {
      const manifest = await store.findLanguageManifest(code);
      if (!manifest) throw new Error(`No language manifest of "${code}"`);
      const entries = await store.findEntries([manifest.id]);
      return assemblePublishedApps(inputs, code, { langCode: code, id: manifest.id, version: manifest.version, state: manifest.state, entries });
    }),
  );
  return { before, after: filesOf(lists) };
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let languages: { code: string; displayName: string }[] = [];
  let packs: ContentItemRecord[] = [];
  let overrides: LanguageAppOverrideRecord[] = [];
  let repository: GameManifestsRepository;
  let logs: string[] = [];
  let failFor: string | undefined;
  let madeMeanwhile: string | undefined;

  let reads: string[] = [];
  let starts = 0;

  const inputs = () => ({ ...inputsOf(packs), overrides });
  /** The repository as the start-up step sees it, counting how it looks the language manifests up. */
  const counted = (): GameManifestsRepository => ({
    ...repository,
    findAll: (filter) => {
      reads.push(`findAll ${JSON.stringify(filter ?? {})}`);
      return repository.findAll(filter);
    },
    findLanguageManifest: (code) => {
      reads.push(`findLanguageManifest ${code}`);
      return repository.findLanguageManifest(code);
    },
  });
  /** `asPullRequest1`: the start-up step as pull request 1 ran it, which knew no rebuild and recorded no step. */
  const ensure = (asPullRequest1 = false) => {
    starts += 1;
    const seen = counted();
    const part1 = asPullRequest1 ? { stepDone: () => Promise.resolve(true), recordStep: () => Promise.resolve() } : {};
    const insert: GameManifestsRepository['insert'] = async (stored) => {
      if (stored.manifest.langCode === failFor) throw new Error('disk full');
      if (stored.manifest.langCode === madeMeanwhile) {
        // Another instance stores its language manifest between this start's read and its insert.
        madeMeanwhile = undefined;
        await repository.insert({ manifest: { ...stored.manifest, id: `other-${stored.manifest.langCode}` }, entries: [] });
      }
      return repository.insert(stored);
    };
    return ensureLanguageManifests({
      repository: { ...seen, insert, ...part1 },
      languages: () => Promise.resolve(languages),
      slots: () => Promise.resolve(inputs()),
      logger: createLogger({ level: 'info', write: (line) => logs.push(line) }),
      now: () => NOW,
    });
  };
  const manifestOf = async (code: string): Promise<GameManifest> => {
    const manifest = await repository.findLanguageManifest(code);
    if (!manifest) throw new Error(`No language manifest of "${code}"`);
    return viewGameManifest({ manifest, entries: await repository.findEntries([manifest.id]) }, inputs());
  };
  const game = async (key: string, code = 'sw') => {
    const found = (await manifestOf(code)).entries.find((entry) => entry.appKey === key);
    if (!found) throw new Error(`No game "${key}"`);
    return found;
  };

  given(/^the languages "(.*)" \((.*)\) and "(.*)" \((.*)\)$/, (a: string, aName: string, b: string, bName: string) => {
    languages = [
      { code: a, displayName: aName },
      { code: b, displayName: bName },
    ];
    repository = createMockGameManifestsRepository({ manifests: [], entries: [] });
    logs = [];
    failFor = undefined;
    madeMeanwhile = undefined;
    reads = [];
    starts = 0;
  });

  and('the packs:', (rows: Row[]) => {
    packs = rows.map(packRecord);
  });

  and('the overrides:', (rows: Row[]) => {
    overrides = rows.map((row) => ({
      langCode: cell(row, 'lang'),
      appKey: cell(row, 'appKey'),
      state: cell(row, 'state') as LanguageAppOverrideRecord['state'],
      title: cell(row, 'title') === '' ? null : cell(row, 'title'),
      sortOrder: cell(row, 'order') === '' ? null : Number(cell(row, 'order')),
      updatedBy: 'editor@curiouslearning.org',
      updatedAt: new Date('2026-12-01T10:00:00.000Z'),
    }));
  });

  given(/^the language pack of "(.*)" in "(.*)" v(\d+), (removed from the Apps tab|not ready|added later)$/, (engine: string, code: string, version: string, how: string) => {
    packs.push(packRecord({ kind: 'lang', engine, lang: code, version, ready: how === 'not ready' ? 'no' : 'yes' }));
    if (how === 'removed from the Apps tab') {
      overrides.push({ langCode: code, appKey: engine, state: 'removed', title: null, sortOrder: null, updatedBy: 'editor@curiouslearning.org', updatedAt: NOW });
    }
  });

  given(/^the book "(.*)" of "(.*)" has a language pack in "(.*)" and no book pack$/, (book: string, engine: string, code: string) => {
    packs.push(packRecord({ kind: 'lang', engine, book, lang: code, version: '1' }));
  });

  given(/^the language "(.*)" \((.*)\) has no pack$/, (code: string, displayName: string) => {
    languages.push({ code, displayName });
  });

  given('storing the manifest of "ha" fails', () => {
    failFor = 'ha';
  });

  when('the language manifests are ensured', async () => {
    await ensure();
  });

  then(/^the language manifest of "(.*)" should list "(.*)"$/, async (code: string, keys: string) => {
    expect((await manifestOf(code)).entries.map((entry) => entry.appKey)).toEqual(list(keys));
  });

  and(/^its game "(.*)" should be (on|off), (?:titled "(.*)"|with the default title)$/, async (key: string, state: string, title: string | undefined) => {
    const found = await game(key);
    expect({ enabled: found.enabled, isDefaultTitle: found.isDefaultTitle }).toEqual({ enabled: state === 'on', isDefaultTitle: title === undefined });
    if (title !== undefined) expect(found.title).toBe(title);
  });

  and(/^the language manifest of "(.*)" should be named "(.*)" at version (\d+), made by "(.*)" at 08:00$/, async (code: string, name: string, version: string, by: string) => {
    expect(await manifestOf(code)).toMatchObject({
      purpose: 'language',
      name,
      version: Number(version),
      createdBy: by,
      updatedBy: by,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
  });

  // #122: the change-over keeps what ships: Production.
  then(/^the language manifest of "(.*)" should be in the state "(.*)"$/, async (code: string, state: string) => {
    expect((await repository.findLanguageManifest(code))?.state).toBe(state);
  });

  then(/^the game "(.*)" of "(.*)" should pin "(.*)"$/, async (key: string, code: string, pins: string) => {
    expect((await game(key, code)).packs.map((pack) => pack.pinned?.id ?? '-')).toEqual(list(pins));
  });

  and(/^the game "(.*)" of "(.*)" should have the problem "(.*)" and not be visible$/, async (key: string, code: string, problem: string) => {
    const found = await game(key, code);
    expect(found.problems.map((item) => item.code)).toContain(problem);
    expect(found.visible).toBe(false);
  });

  given(/^an editor removed "(.*)" from the language manifest of "(.*)"$/, async (key: string, code: string) => {
    const manifest = await repository.findLanguageManifest(code);
    await repository.write(manifest?.id ?? '', (current) =>
      Promise.resolve({
        manifest: { ...current.manifest, version: current.manifest.version + 1 },
        entries: current.entries.filter((entry) => entry.appKey !== key).map((entry, index) => ({ ...entry, position: index + 1 })),
      }),
    );
  });

  and(/^(\d+) "game manifest made" lines should have been logged in all$/, (count: string) => {
    expect(logs.filter((line) => line.includes('"game manifest made"'))).toHaveLength(Number(count));
  });

  then(/^the log should say "game manifest made" for "(.*)" with (\d+) games? and for "(.*)" with (\d+) games?$/, (a: string, aCount: string, b: string, bCount: string) => {
    const made = logs
      .map((line) => JSON.parse(line) as { msg: string; langCode?: string; games?: number })
      .filter((line) => line.msg === 'game manifest made')
      .map((line) => [line.langCode, line.games]);
    expect(made).toEqual(
      expect.arrayContaining([
        [a, Number(aCount)],
        [b, Number(bCount)],
      ]),
    );
  });

  then('ensuring the language manifests should fail', async () => {
    const error = await captureError(ensure);
    expect(error).toBeInstanceOf(Error);
    expect(await repository.findLanguageManifest('ha')).toBeUndefined();
  });

  then('each start should have read the language manifests in one query, not one per language (#121 review)', () => {
    expect(reads).toEqual(Array.from({ length: starts }, () => 'findAll {"purpose":"language"}'));
  });

  then(/^the v2 files from the language manifests should equal those from the app lists, byte for byte, and list (\d+) apps$/, async (count: string) => {
    const { before, after } = await compareFiles(['sw', 'en'], inputs());
    expect([...after.entries()]).toEqual([...before.entries()]);
    const appsIn = [...after.entries()].filter(([path]) => path.includes('/languages/')).flatMap(([, text]) => (JSON.parse(text) as { apps: unknown[] }).apps);
    expect(appsIn).toHaveLength(Number(count));
  });

  then(
    /^for (\d+) generated sets of packs and overrides, the v2 files from the freshly made manifests should equal those from the app lists, byte for byte$/,
    async (count: string) => {
      let published = 0;
      for (let seed = 1; seed <= Number(count); seed += 1) {
        const { codes, inputs: generated } = generatedSet(seed);
        const { before, after } = await compareFiles(codes, generated);
        if (JSON.stringify([...after.entries()]) !== JSON.stringify([...before.entries()])) {
          throw new Error(`Generated set ${String(seed)}: the files differ`);
        }
        if (before.size > 1) published += 1;
      }
      // The sets are not all empty: most of them publish something.
      expect(published).toBeGreaterThan(Number(count) / 2);
    },
  );

  given(/^another instance makes the language manifest of "(.*)" just before this start stores it$/, (code: string) => {
    madeMeanwhile = code;
  });

  when('two starts ensure the language manifests at once', async () => {
    await Promise.all([ensure(), ensure()]);
  });

  then(/^the language manifest of "(.*)" should be "(.*)"$/, async (code: string, id: string) => {
    expect((await repository.findLanguageManifest(code))?.id).toBe(id);
  });

  then(/^the language manifests should be one for each of "(.*)"$/, async (codes: string) => {
    expect((await repository.findAll({ purpose: 'language' })).map((manifest) => manifest.langCode)).toEqual(list(codes));
  });

  given('the language manifests were made at a first start of pull request 1', async () => {
    await ensure(true);
  });

  given(/^"(.*)" was removed from the Apps tab of "(.*)"$/, (key: string, code: string) => {
    overrides = [
      ...overrides.filter((row) => !(row.langCode === code && row.appKey === key)),
      { langCode: code, appKey: key, state: 'removed', title: null, sortOrder: null, updatedBy: 'editor@curiouslearning.org', updatedAt: NOW },
    ];
  });

  given(/^the pack "(.*)" of "(.*)" v(\d+) was uploaded later$/, (kind: string, engine: string, version: string) => {
    packs.push(packRecord({ kind, engine, version }));
  });

  then(/^"game manifest (made|rebuilt)" should have been logged only for "(.*)"$/, (what: string, codes: string) => {
    const made = logs
      .map((line) => JSON.parse(line) as { msg: string; langCode?: string })
      .filter((line) => line.msg === `game manifest ${what}`)
      .map((line) => line.langCode);
    expect(made.sort()).toEqual(list(codes));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.adopt.service.feature'))], [steps]);
