import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord } from '@/features/content-items';
import type { CoreRecord, EngineRecord } from '@/features/engines';
import { featurePath } from '@test/support/test-app';
import { createActivityLibraryService, type ActivityLibraryDeps, type ActivityLibraryService } from '../activity-library.service';
import type { ActivityLanguage, ActivityLibrary, TierSummary } from '../activity-library.types';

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
