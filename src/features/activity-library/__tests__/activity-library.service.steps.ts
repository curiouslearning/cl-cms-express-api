import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import type { LanguageApp } from '@/features/language-apps';
import type { AppAssetCheck } from '@/features/language-assets';
import type { CoreRecord, EngineRecord } from '@/features/engines';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createActivityLibraryService, type ActivityLibraryDeps, type ActivityLibraryService } from '../activity-library.service';
import type { ActivityEngineDetail, ActivityLangDetail, ActivityLanguage, ActivityLibrary, RequirementsSummary, TierSummary, TierVersion } from '../activity-library.types';

type Kind = ContentItemRecord['kind'];

const listOf = (spec: string): string[] => (spec === '' ? [] : spec.split(',').map((part) => part.trim()));

const AT = Date.parse('2026-01-01T00:00:00.000Z');

/** The tree as indented text lines (the feature's notation). */
const summaryText = ({ count, newest }: TierSummary): string => `${String(count)}/${newest ? `v${String(newest.version)}` : '-'}`;
const languageLines = (languages: ActivityLanguage[], indent: string): string[] =>
  languages.map((language) => `${indent}lang ${language.langCode} ${language.languageDisplayName ?? '-'} ${summaryText(language.lang)}`);
const render = (tree: ActivityLibrary): string =>
  tree.engines
    .flatMap((engine) => [
      `${engine.slug} ${engine.title} ${engine.kind} ${engine.initialized ? 'initialized' : 'new'} engine ${summaryText(engine.engine)}`,
      ...engine.books.flatMap((book) => [
        `  book ${book.slug} ${book.title} ${book.initialized ? 'initialized' : 'new'} core ${summaryText(book.core)}`,
        ...languageLines(book.languages, '    '),
      ]),
      ...languageLines(engine.languages, '  '),
    ])
    .join('\n');

const steps: StepDefinitions = ({ given, when, then }) => {
  let engines: EngineRecord[] = [];
  let cores: CoreRecord[] = [];
  let engineSlugs: string[] = [];
  let coreSlugs: { engineSlug: string; slug: string }[] = [];
  let items: ContentItemRecord[] = [];
  let names = new Map<string, string>();
  let tree: ActivityLibrary | undefined;
  let detail: ActivityEngineDetail | undefined;
  let error: unknown;
  let requirements = new Map<string, RequirementsSummary>();
  let languageApps = new Map<string, LanguageApp>();
  let checks = new Map<string, AppAssetCheck['status']>();
  let checked: string[] = [];
  let tier: ActivityLangDetail | undefined;
  let reads: string[] = [];

  const deps = (): ActivityLibraryDeps => ({
    engines: {
      findAll: () => Promise.resolve([...engines]),
      findCores: (engineSlug) => {
        reads.push(`cores ${engineSlug ?? 'all'}`);
        return Promise.resolve(cores.filter((core) => engineSlug === undefined || core.engineSlug === engineSlug));
      },
      findEngineSlugReservations: () =>
        Promise.resolve(engineSlugs.map((slug) => ({ slug, createdBy: null, createdAt: new Date(AT) }))),
      findCoreSlugReservations: (engineSlug) => {
        reads.push(`core slugs ${engineSlug ?? 'all'}`);
        return Promise.resolve(
          coreSlugs
            .filter((reservation) => engineSlug === undefined || reservation.engineSlug === engineSlug)
            .map((reservation) => ({ ...reservation, createdBy: null, createdAt: new Date(AT) })),
        );
      },
    },
    contentItems: {
      findAll: (filter) => {
        reads.push(`items ${filter?.engineSlug ?? 'all'}`);
        return Promise.resolve(items.filter((item) => filter?.engineSlug === undefined || item.engineSlug === filter.engineSlug));
      },
    },
    languageNames: () => Promise.resolve(new Map(names)),
    requirementsOf: ({ engineSlug, coreSlug }) => {
      const key = coreSlug === null ? engineSlug : `${engineSlug}:${coreSlug}`;
      return Promise.resolve(requirements.get(key) ?? null);
    },
    appOf: (langCode, appKey) => Promise.resolve(languageApps.get(`${langCode}|${appKey}`)),
    checkApp: (app, langCode) => {
      checked.push(`${app.appKey} in ${langCode}`);
      return Promise.resolve<AppAssetCheck>({
        appId: app.appId,
        engine: app.engineSlug,
        book: app.bookSlug,
        title: app.title,
        status: checks.get(app.appKey) ?? 'no-requirements',
        message: null,
        rules: [],
      });
    },
  });
  const service = (): ActivityLibraryService => createActivityLibraryService(deps());

  const engine = (slug: string, title: string, hasCoreLevel: boolean): EngineRecord => ({
    slug,
    title,
    urlTemplate: `https://${slug}.example.org/{lang}`,
    userType: 'child',
    hasCoreLevel,
    orientation: 'portrait',
    cacheable: true,
    createdAt: new Date(AT),
  });

  const addVersions = (kind: Kind, engineSlug: string, bookSlug: string, langCode: string, versions: string): void => {
    for (const version of listOf(versions).map(Number)) {
      const id = `${engineSlug}-${bookSlug}-${langCode}-${kind}-v${String(version)}`;
      items.push({
        id,
        kind,
        engineSlug,
        bookSlug,
        langCode,
        version,
        status: 'development',
        filename: `${id}.zip`,
        size: 1000 * version,
        storageKey: `zips/${id}.zip`,
        iconStorageKey: null,
        versionNotes: '',
        uploadedBy: 'editor@curiouslearning.org',
        promotedBy: null,
        promotedAt: null,
        demotedBy: null,
        demotedAt: null,
        lastPromotedBy: null,
        lastPromotedAt: null,
        createdAt: new Date(AT + (items.length + 1) * 60_000),
        packBytes: null,
        packFileCount: null,
        iconBytes: null,
        iconSha256: null,
        sha256: null,
        uploadedRole: null,
      });
    }
  };

  given(/^the languages are named "(.*)"$/, (spec: string) => {
    engines = [];
    cores = [];
    engineSlugs = [];
    coreSlugs = [];
    items = [];
    tree = undefined;
    detail = undefined;
    error = undefined;
    requirements = new Map();
    languageApps = new Map();
    checks = new Map();
    checked = [];
    tier = undefined;
    reads = [];
    names = new Map(listOf(spec).map((pair) => pair.split(' ') as [string, string]));
  });

  given(/^the engine "(.+)" titled "(.+)" (with|without) a core level$/, (slug: string, title: string, how: string) => {
    engines.push(engine(slug, title, how === 'with'));
  });

  given(/^"([^"]+)" has the book "(.+)" titled "(.+)"$/, (engineSlug: string, slug: string, title: string) => {
    cores.push({ engineSlug, slug, title, createdAt: new Date(AT) });
  });

  given(/^the engine slug "(.+)" is reserved$/, (slug: string) => {
    engineSlugs.push(slug);
  });

  given(/^the book slug "(.+)" of "(.+)" is reserved$/, (slug: string, engineSlug: string) => {
    coreSlugs.push({ engineSlug, slug });
  });

  given(/^"([^"]+)" has engine versions (.+)$/, (engineSlug: string, versions: string) => {
    addVersions('engine', engineSlug, '', '', versions);
  });

  given(/^"([^"]+)" has "([^"]+)" lang versions (.+)$/, (engineSlug: string, langCode: string, versions: string) => {
    addVersions('lang', engineSlug, '', langCode, versions);
  });

  given(/^"([^"]+)" book "([^"]+)" has core versions (.+)$/, (engineSlug: string, bookSlug: string, versions: string) => {
    addVersions('core', engineSlug, bookSlug, '', versions);
  });

  given(
    /^"([^"]+)" book "([^"]+)" has "([^"]+)" lang versions (.+)$/,
    (engineSlug: string, bookSlug: string, langCode: string, versions: string) => {
      addVersions('lang', engineSlug, bookSlug, langCode, versions);
    },
  );

  given(
    /^the "(.+)" "(.+)" lang version (\d+) was uploaded by "(.+)" with notes "(.*)", (\d+) bytes, a pack of (\d+) bytes in (\d+) files and an icon$/,
    (engineSlug: string, langCode: string, version: string, by: string, notes: string, size: string, packBytes: string, files: string) => {
      const item = items.find(
        (entry) => entry.kind === 'lang' && entry.engineSlug === engineSlug && entry.langCode === langCode && entry.version === Number(version),
      );
      if (item === undefined) throw new Error('No such version in the scenario');
      Object.assign(item, {
        uploadedBy: by,
        versionNotes: notes,
        size: Number(size),
        packBytes: Number(packBytes),
        packFileCount: Number(files),
        iconStorageKey: `icons/${item.id}.png`,
      });
    },
  );

  given(
    /^the requirements in force for "(.+)" are "(.+)" revision "(.+)" with (\d+) rules$/,
    (key: string, source: RequirementsSummary['source'], revision: string, rules: string) => {
      requirements.set(key, { source, revision: revision === 'none' ? null : Number(revision), ruleCount: Number(rules) });
    },
  );

  when(/^the detail of "(.+)" is read$/, async (slug: string) => {
    error = await captureError(async () => {
      detail = await service().engine(slug);
    });
  });

  const versionsText = (versions: readonly TierVersion[] | undefined): string =>
    (versions ?? []).map((version) => `v${String(version.version)}`).join(', ');

  then(/^the detail's engine versions should be "(.*)"$/, (expected: string) => {
    expect(error).toBeUndefined();
    expect(versionsText(detail?.versions)).toBe(expected);
  });

  then(/^the detail's languages should be "(.*)"$/, (expected: string) => {
    expect(detail?.languages.map((language) => language.langCode).join(', ')).toBe(expected);
  });

  then("the detail's settings should be:", (expected: string) => {
    expect(error).toBeUndefined();
    expect(detail?.settings).toEqual(JSON.parse(expected));
  });

  then("the detail's requirements should be:", (expected: string) => {
    expect(detail?.requirements).toEqual(JSON.parse(expected));
  });

  then(
    /^the detail's book "(.+)" should have the core versions "(.*)" and the requirements:$/,
    (slug: string, versions: string, expected: string) => {
      const book = detail?.books.find((entry) => entry.slug === slug);
      expect(versionsText(book?.versions)).toBe(versions);
      expect(book?.requirements).toEqual(JSON.parse(expected));
    },
  );

  then(/^it should fail as "(.+)" with "(.+)"$/, (name: string, message: string) => {
    expectErrorNamed(error, name);
    expect((error as Error).message).toContain(message);
  });

  given(/^(English|"(.+)") has the app "(.+)" "(on|off|removed)", (visible|hidden)$/, (_who: string, code: string | undefined, appKey: string, state: LanguageApp['state'], shown: string) => {
    const langCode = code ?? 'en';
    const [engineSlug = '', bookSlug = null] = appKey.split(':');
    languageApps.set(`${langCode}|${appKey}`, {
      appKey,
      appId: `${appKey}::${langCode}`,
      engineSlug,
      bookSlug,
      state,
      title: appKey,
      defaultTitle: appKey,
      isDefaultTitle: true,
      order: null,
      packs: [],
      icon: null,
      engine: null,
      problems: [],
      visible: shown === 'visible',
    });
  });

  given(/^the library check of "(.+)" is "(.+)"$/, (appKey: string, status: AppAssetCheck['status']) => {
    checks.set(appKey, status);
  });

  const readTier = async (engineSlug: string, book: string | null, code: string): Promise<void> => {
    error = await captureError(async () => {
      tier = await service().lang(engineSlug, book, code);
    });
  };

  when(/^the "([^"]+)" "([^"]+)" language tier is read$/, (engineSlug: string, code: string) => readTier(engineSlug, null, code));

  when(/^the "([^"]+)" book "([^"]+)" "([^"]+)" language tier is read$/, (engineSlug: string, book: string, code: string) =>
    readTier(engineSlug, book === '-' ? null : book, code),
  );

  then("the tier's heads should be:", (expected: string) => {
    expect(error).toBeUndefined();
    expect({ engine: tier?.engine, book: tier?.book, language: tier?.language }).toEqual(JSON.parse(expected));
  });

  then(/^the tier's versions should be "(.*)"$/, (expected: string) => {
    expect(versionsText(tier?.versions)).toBe(expected);
  });

  then(/^the tier's app should be "(.+)" "(.+)", (visible|hidden)$/, (appKey: string, state: string, shown: string) => {
    expect(error).toBeUndefined();
    expect(tier?.app).toEqual({ appKey, state, title: appKey, visible: shown === 'visible', problems: [], packs: [] });
  });

  then(/^the tier's app should be "none"$/, () => {
    expect(error).toBeUndefined();
    expect(tier?.app).toBeNull();
  });

  then(/^the tier's library check should be "(.+)"$/, (status: string) => {
    if (status === 'none') expect(tier?.library).toBeNull();
    else expect(tier?.library?.status).toBe(status);
  });

  then(/^the library check should have been run for "(.+)" in "(.+)"$/, (appKey: string, code: string) => {
    expect(checked).toEqual([`${appKey} in ${code}`]);
  });

  then('no library check should have been run', () => {
    expect(checked).toEqual([]);
  });

  given(/^the "(.+)" "(.+)" lang version (\d+) is stored again with the id "(.+)"$/, (engineSlug: string, langCode: string, version: string, id: string) => {
    const item = items.find(
      (entry) => entry.kind === 'lang' && entry.engineSlug === engineSlug && entry.langCode === langCode && entry.version === Number(version),
    );
    if (item === undefined) throw new Error('No such version in the scenario');
    items.push({ ...item, id });
  });

  then(/^the newest version of "(.+)" "(.+)" should have the id "(.+)"$/, (engineSlug: string, langCode: string, id: string) => {
    const language = tree?.engines.find((entry) => entry.slug === engineSlug)?.languages.find((entry) => entry.langCode === langCode);
    expect(language?.lang.newest?.id).toBe(id);
  });

  then(/^the uploads and books should have been read for "(.+)" only$/, (slug: string) => {
    expect([...reads].sort()).toEqual([`core slugs ${slug}`, `cores ${slug}`, `items ${slug}`]);
  });

  when('the tree is read', async () => {
    tree = await service().tree();
  });

  then('the tree should be:', (expected: string) => {
    expect(tree && render(tree)).toBe(expected.trim());
  });

  then('reading the tree again should give the same answer', async () => {
    expect(await service().tree()).toEqual(tree);
  });

  then(/^the newest version of "(.+)" "(.+)" should be:$/, (engineSlug: string, langCode: string, expected: string) => {
    const language = tree?.engines.find((entry) => entry.slug === engineSlug)?.languages.find((entry) => entry.langCode === langCode);
    expect(language?.lang.newest).toEqual(JSON.parse(expected));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'activity-library.service.feature'))], [steps]);
