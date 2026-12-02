import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import type { CoreRecord, EngineRecord } from '@/features/engines';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createActivityLibraryService, type ActivityLibraryDeps, type ActivityLibraryService } from '../activity-library.service';
import type { ActivityEngineDetail, ActivityLanguage, ActivityLibrary, RequirementsSummary, TierSummary, TierVersion } from '../activity-library.types';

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
  let asked: string[] = [];

  const deps = (): ActivityLibraryDeps => ({
    engines: {
      findAll: () => Promise.resolve([...engines]),
      findCores: () => Promise.resolve([...cores]),
      findEngineSlugReservations: () =>
        Promise.resolve(engineSlugs.map((slug) => ({ slug, createdBy: null, createdAt: new Date(AT) }))),
      findCoreSlugReservations: () =>
        Promise.resolve(coreSlugs.map((reservation) => ({ ...reservation, createdBy: null, createdAt: new Date(AT) }))),
    },
    contentItems: { findAll: () => Promise.resolve([...items]) },
    languageNames: () => Promise.resolve(new Map(names)),
    requirementsOf: ({ engineSlug, coreSlug }) => {
      const key = coreSlug === null ? engineSlug : `${engineSlug}:${coreSlug}`;
      asked.push(key);
      return Promise.resolve(requirements.get(key) ?? null);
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
    asked = [];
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

  then(/^the requirements should not have been asked for "(.+)"$/, (key: string) => {
    expect(asked).not.toContain(key);
  });

  then(/^it should fail as "(.+)" with "(.+)"$/, (name: string, message: string) => {
    expectErrorNamed(error, name);
    expect((error as Error).message).toContain(message);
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
