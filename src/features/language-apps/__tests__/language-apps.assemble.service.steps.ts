import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ContentItemRecord, ContentKind } from '@/features/content-items';
import type { EngineRecord, Orientation } from '@/features/engines';
import { createV2Validator } from '@/features/v2-format';
import { featurePath } from '@test/support/test-app';
import { assembleLanguageApps, assembleManifestApps, assemblePublishedApps } from '../language-apps.assemble';
import type { LanguageAppsInputs } from '../language-apps.inputs';
import type { LanguageAppOverrideRecord } from '../language-apps.repository';
import type { AppState, LanguageApp, LanguageAppList, ManifestEntryPins } from '../language-apps.types';

type Row = Record<string, string>;

const cell = (row: Row, name: string): string => (row[name] ?? '').trim();

/** Default pack id: `<kind>-<engine>[-<book>][-<lang>]-v<version>`. */
const packId = (kind: string, engine: string, book: string, lang: string, version: string): string =>
  [kind, engine, book, lang].filter((part) => part !== '').join('-') + `-v${version}`;

const pack = (row: Row): ContentItemRecord => {
  const kind = cell(row, 'kind') as ContentKind;
  const engineSlug = cell(row, 'engine');
  const bookSlug = cell(row, 'book');
  const langCode = cell(row, 'lang');
  const version = cell(row, 'version');
  const id = cell(row, 'id') || packId(kind, engineSlug, bookSlug, langCode, version);
  const ready = cell(row, 'ready');
  const [iconBytes = '', iconSha256 = ''] = cell(row, 'icon').split(':');
  return {
    id,
    kind,
    engineSlug,
    bookSlug,
    langCode,
    version: Number(version),
    status: (cell(row, 'status') || 'development') as ContentItemRecord['status'],
    filename: `${id}.zip`,
    size: 1,
    storageKey: `zips/${id}.zip`,
    iconStorageKey: cell(row, 'privateIcon') === 'yes' ? `icons/${id}.png` : null,
    versionNotes: '',
    uploadedBy: null,
    promotedBy: null,
    promotedAt: null,
    demotedBy: null,
    demotedAt: null,
    lastPromotedBy: null,
    lastPromotedAt: null,
    createdAt: new Date('2026-11-19T10:00:00.000Z'),
    packBytes: ready === '' ? null : Number(ready),
    packFileCount: ready === '' ? null : 1,
    iconBytes: iconBytes === '' ? null : Number(iconBytes),
    iconSha256: iconSha256 === '' ? null : iconSha256,
    sha256: null,
    uploadedRole: null,
  };
};

const ORIENTATION: Record<string, Orientation> = { ftm: 'landscape', crwp: 'portrait' };

const engine = (row: Row): EngineRecord => {
  const slug = cell(row, 'slug');
  return {
    slug,
    title: cell(row, 'title'),
    urlTemplate: cell(row, 'urlTemplate'),
    userType: cell(row, 'userType'),
    hasCoreLevel: slug === 'crwp',
    orientation: ORIENTATION[slug] ?? 'auto',
    cacheable: cell(row, 'cacheable') !== 'false',
    createdAt: new Date('2026-03-01T10:00:00.000Z'),
  };
};

const override = (row: Row): LanguageAppOverrideRecord => ({
  langCode: cell(row, 'lang'),
  appKey: cell(row, 'appKey'),
  state: (cell(row, 'state') || 'on') as AppState,
  title: row['title'] === undefined || row['title'] === '' ? null : row['title'],
  sortOrder: cell(row, 'order') === '' ? null : Number(cell(row, 'order')),
  updatedBy: 'editor@example.org',
  updatedAt: new Date('2026-11-19T10:00:00.000Z'),
});

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let inputs: LanguageAppsInputs;
  let result: LanguageAppList;
  let pair: [LanguageAppList, LanguageAppList];

  const app = (key: string): LanguageApp => {
    const found = result.apps.find((candidate) => candidate.appKey === key);
    if (!found) throw new Error(`No app "${key}" in ${result.apps.map((a) => a.appKey).join(', ')}`);
    return found;
  };

  given('the engines:', (rows: Row[]) => {
    inputs = { langPacks: [], enginePacks: [], corePacks: [], engines: rows.map(engine), cores: [], overrides: [] };
  });

  and('the books:', (rows: Row[]) => {
    inputs.cores = rows.map((row) => ({
      engineSlug: cell(row, 'engine'),
      slug: cell(row, 'slug'),
      title: cell(row, 'title'),
      createdAt: new Date('2026-03-02T10:00:00.000Z'),
    }));
  });

  given(/^the packs:$/, (rows: Row[]) => {
    const packs = rows.map(pack);
    inputs.langPacks.push(...packs.filter((item) => item.kind === 'lang'));
    inputs.enginePacks.push(...packs.filter((item) => item.kind === 'engine'));
    inputs.corePacks.push(...packs.filter((item) => item.kind === 'core'));
  });

  given(/^the overrides:$/, (rows: Row[]) => {
    inputs.overrides.push(...rows.map(override));
  });

  given(/^the override "(.*)" "(.*)" has the title "(.*)"$/, (lang: string, key: string, title: string) => {
    // A quoted step argument keeps leading and trailing spaces (table cells are trimmed by Gherkin).
    inputs.overrides = inputs.overrides.map((row) => (row.langCode === lang && row.appKey === key ? { ...row, title } : row));
    expect(inputs.overrides.find((row) => row.langCode === lang && row.appKey === key)?.title).toBe(title);
  });

  given(/^the engine "(.*)" is not cacheable$/, (slug: string) => {
    inputs.engines = inputs.engines.map((row) => (row.slug === slug ? { ...row, cacheable: false } : row));
  });

  given(/^the engine "(.*)" has the user type "(.*)"$/, (slug: string, userType: string) => {
    inputs.engines = inputs.engines.map((row) => (row.slug === slug ? { ...row, userType } : row));
  });

  given(/^the engine "(.*)" has the URL template "(.*)"$/, (slug: string, urlTemplate: string) => {
    inputs.engines = inputs.engines.map((row) => (row.slug === slug ? { ...row, urlTemplate } : row));
  });

  given(/^there is no engine record for "(.*)"$/, (slug: string) => {
    inputs.engines = inputs.engines.filter((row) => row.slug !== slug);
  });

  given(/^the language packs of "(.*)" in "(.*)" are deleted$/, (key: string, lang: string) => {
    inputs.langPacks = inputs.langPacks.filter(
      (item) => !(item.langCode === lang && (item.bookSlug === '' ? item.engineSlug : `${item.engineSlug}:${item.bookSlug}`) === key),
    );
  });

  when(/^the list of "(.*)" is built$/, (langCode: string) => {
    result = assembleLanguageApps(inputs, langCode);
  });

  // #121: the entries of a manifest, with the item each part pins (an empty cell = no pin).
  const entriesOf = (rows: Row[]): ManifestEntryPins[] => {
    const pin = (row: Row, name: string): string | null => (cell(row, name) === '' ? null : cell(row, name));
    return rows.map((row) => {
      const [engineSlug = '', bookSlug = ''] = cell(row, 'appKey').split(':');
      return {
        appKey: cell(row, 'appKey'),
        engineSlug,
        bookSlug,
        position: Number(cell(row, 'position')),
        engineItemId: pin(row, 'engine'),
        coreItemId: pin(row, 'core'),
        langItemId: cell(row, 'lang'),
        title: pin(row, 'title'),
        enabled: cell(row, 'enabled') !== 'false',
      };
    });
  };

  when(/^the manifest list of "(.*)" is built from the entries:$/, (langCode: string, rows: Row[]) => {
    result = assembleManifestApps(inputs, langCode, entriesOf(rows));
  });

  // #124: the list every reader sees, from a language manifest holding these entries.
  when(/^the published list of "(.*)" is built from a manifest with the entries:$/, (langCode: string, rows: Row[]) => {
    result = assemblePublishedApps(inputs, langCode, { langCode, id: 'm-1', version: 1, state: 'production', entries: entriesOf(rows) });
  });

  when(/^the lists of "(.*)" and "(.*)" are built$/, (a: string, b: string) => {
    pair = [assembleLanguageApps(inputs, a), assembleLanguageApps(inputs, b)];
  });

  then('they should be equal apart from the language code, app ids, URLs and language pack ids', () => {
    const strip = (value: LanguageAppList) => ({
      apps: value.apps.map((item) => ({
        ...item,
        appId: '',
        engine: item.engine && { ...item.engine, url: '' },
        icon: item.icon && { ...item.icon, path: '' },
        packs: item.packs.map((chosen) => (chosen.kind === 'lang' ? { ...chosen, id: '' } : chosen)),
      })),
      visibleCount: value.visibleCount,
    });
    expect(strip(pair[0])).toEqual(strip(pair[1]));
    expect(pair[0].apps.length).toBeGreaterThan(0);
  });

  then(/^the apps should be "(.*)"$/, (keys: string) => {
    expect(result.apps.map((item) => item.appKey)).toEqual(list(keys));
  });

  and(/^the app "(.*)" should match:$/, (key: string, json: string) => {
    expect(app(key)).toMatchObject(JSON.parse(json) as object);
  });

  then(/^the app "(.*)" should have the packs "(.*)"$/, (key: string, packs: string) => {
    expect(
      app(key).packs.map((item) => `${item.id} ${item.kind} v${String(item.version)} ${item.size === null ? 'none' : String(item.size)}`),
    ).toEqual(list(packs));
  });

  and(/^the visible count should be (\d+)$/, (count: string) => {
    expect(result.visibleCount).toBe(Number(count));
  });

  then(/^the app "(.*)" should have no problems and be visible$/, (key: string) => {
    expect(app(key).problems).toEqual([]);
    expect(app(key).visible).toBe(true);
  });

  then(/^the app "(.*)" should have the problems:$/, (key: string, json: string) => {
    expect(app(key).problems).toEqual(JSON.parse(json) as unknown);
  });

  then('the visible apps should pass the v2 language schema', () => {
    // The documented renames (data-model.md): appId → id, engineSlug → engine, bookSlug → book, engine settings flat,
    // packs as { kind, id, size }.
    const file = {
      schemaVersion: 2,
      revision: 1,
      langCode: result.langCode,
      apps: result.apps
        .filter((item) => item.visible)
        .map((item) => ({
          id: item.appId,
          engine: item.engineSlug,
          book: item.bookSlug,
          title: item.title,
          url: item.engine?.url,
          orientation: item.engine?.orientation,
          userType: item.engine?.userType,
          cacheable: item.engine?.cacheable,
          icon: item.icon,
          packs: item.packs.map(({ kind, id, size }) => ({ kind, id, size })),
        })),
    };
    const check = createV2Validator().languageFile(file);
    expect(check.valid ? [] : check.issues).toEqual([]);
    expect(file.apps.length).toBeGreaterThan(0);
  });

  and(/^the apps "(.*)" should not be visible$/, (keys: string) => {
    for (const key of list(keys)) expect(app(key).visible).toBe(false);
  });

  and(/^the app "(.*)" should have problems$/, (key: string) => {
    expect(app(key).problems.length).toBeGreaterThan(0);
  });

  and(/^the app "(.*)" should not be visible$/, (key: string) => {
    expect(app(key).visible).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'language-apps.assemble.service.feature'))], [steps]);
