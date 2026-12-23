import type { ContentItemRecord } from '@/features/content-items';
import type { EngineRecord } from '@/features/engines';
import { APP_URL_PATTERN, USER_TYPES, appId, appKey, iconPath, type PackKind, type UserType } from '@/features/v2-format';
import { compareText } from '@/shared/data/collation';
import type { LanguageAppsInputs } from './language-apps.inputs';
import { pickLiveVersion } from './language-apps.live-version';
import type { LanguageAppOverrideRecord } from './language-apps.repository';
import type {
  AppEngineSettings,
  AppIcon,
  AppProblem,
  AppState,
  ChosenPack,
  LanguageApp,
  LanguageAppList,
  ManifestEntryPins,
  PackRef,
  PublishedManifest,
} from './language-apps.types';

const ref = (item: ContentItemRecord): PackRef => ({ id: item.id, kind: item.kind, version: item.version });

const chosen = (item: ContentItemRecord): ChosenPack => ({ ...ref(item), size: item.packBytes });

const iconOf = (item: ContentItemRecord): AppIcon | null =>
  item.iconBytes === null || item.iconSha256 === null
    ? null
    : { path: iconPath(item.id), size: item.iconBytes, sha256: item.iconSha256 };

const APP_URL = new RegExp(APP_URL_PATTERN, 'u');

const isUserType = (value: string): value is UserType => (USER_TYPES as readonly string[]).includes(value);

/** The engine's URL template filled with the language (and book); a reason when it cannot be (research R15). */
export function fillUrl(template: string, langCode: string, bookSlug: string | null): { url: string } | { reason: string } {
  let url = template.replaceAll('{lang}', langCode);
  if (bookSlug !== null) url = url.replaceAll('{book}', bookSlug);
  if (url.includes('{book}')) return { reason: '{book} is not filled: the app has no book' };
  if (url.includes('{') || url.includes('}')) return { reason: 'the URL template has an unknown placeholder' };
  // The v2 schema's own rule (lower-case http(s)://, no spaces), and a URL the platform can parse.
  if (!APP_URL.test(url) || !URL.canParse(url)) return { reason: 'not an absolute http(s) URL' };
  return { url };
}

const engineSettings = (
  engine: EngineRecord,
  langCode: string,
  bookSlug: string | null,
): { settings: AppEngineSettings; problems: AppProblem[] } => {
  const problems: AppProblem[] = [];
  const userType = isUserType(engine.userType) ? engine.userType : null;
  if (userType === null) {
    problems.push({ code: 'invalid-engine-settings', field: 'userType', reason: 'must be child, parent or both' });
  }
  const filled = fillUrl(engine.urlTemplate, langCode, bookSlug);
  if ('reason' in filled) problems.push({ code: 'invalid-engine-settings', field: 'url', reason: filled.reason });
  return {
    settings: {
      orientation: engine.orientation,
      userType,
      cacheable: engine.cacheable,
      urlTemplate: engine.urlTemplate,
      url: 'url' in filled ? filled.url : null,
    },
    problems,
  };
};

/** List order (spec 029 FR-008): saved orders first, ascending; then title (fixed collation); then app key. */
export const byListOrder = (a: LanguageApp, b: LanguageApp): number => {
  if (a.order !== null && b.order === null) return -1;
  if (a.order === null && b.order !== null) return 1;
  if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order;
  const byTitle = compareText(a.title, b.title);
  if (byTitle !== 0) return byTitle;
  if (a.appKey === b.appKey) return 0;
  return a.appKey < b.appKey ? -1 : 1;
};

const group = <K, V>(values: readonly V[], key: (value: V) => K): Map<K, V[]> => {
  const groups = new Map<K, V[]>();
  for (const value of values) groups.set(key(value), [...(groups.get(key(value)) ?? []), value]);
  return groups;
};

/** What every app is described from: the engine records and the book titles of the loaded inputs. */
interface Catalogue {
  engines: Map<string, EngineRecord>;
  bookTitles: Map<string, string>;
}

const catalogueOf = (inputs: LanguageAppsInputs): Catalogue => ({
  engines: new Map(inputs.engines.map((engine) => [engine.slug, engine])),
  bookTitles: new Map(inputs.cores.map((core) => [`${core.engineSlug}|${core.slug}`, core.title])),
});

/** One slot's pack, or the id of a pinned pack that no longer exists (#121). */
interface Slot {
  item: ContentItemRecord | undefined;
  missingId?: string;
}

interface AppParts {
  engineSlug: string;
  bookSlug: string | null;
  engine: Slot;
  core: Slot;
  lang: Slot;
  state: AppState;
  savedTitle: string;
  order: number | null;
}

/** One app from its chosen (or pinned) packs, with its problems in the fixed order of spec 029 FR-004. */
const describeApp = (catalogue: Catalogue, langCode: string, parts: AppParts): LanguageApp => {
  const { engineSlug, bookSlug, state, savedTitle } = parts;
  const engine = catalogue.engines.get(engineSlug);
  const enginePack = parts.engine.item;
  const corePack = bookSlug === null ? undefined : parts.core.item;
  const lang = parts.lang.item;
  const packs = [enginePack, corePack, lang].filter((item): item is ContentItemRecord => item !== undefined);
  const icon = lang === undefined ? null : iconOf(lang);
  const missing = (kind: PackKind, slot: Slot): AppProblem[] =>
    slot.missingId === undefined ? [] : [{ code: 'pinned-version-missing', kind, itemId: slot.missingId }];

  // Problems in a fixed order (spec 029 FR-004): runtime, engine settings, book pack, (#121) the language pack, icon,
  // packs not ready. A pinned version that no longer exists takes the place of its slot's "missing" problem.
  const problems: AppProblem[] = [];
  if (engine === undefined) problems.push({ code: 'missing-runtime', missing: 'engine-record' });
  else if (parts.engine.missingId !== undefined) problems.push(...missing('engine', parts.engine));
  else if (enginePack === undefined) problems.push({ code: 'missing-runtime', missing: 'engine-pack' });
  const settings = engine === undefined ? undefined : engineSettings(engine, langCode, bookSlug);
  problems.push(...(settings?.problems ?? []));
  if (bookSlug !== null && parts.core.missingId !== undefined) problems.push(...missing('core', parts.core));
  else if (bookSlug !== null && corePack === undefined) problems.push({ code: 'missing-book-pack', bookSlug });
  problems.push(...missing('lang', parts.lang));
  if (lang !== undefined && icon === null) problems.push({ code: 'missing-icon', pack: ref(lang) });
  for (const item of packs) if (item.packBytes === null) problems.push({ code: 'pack-not-ready', pack: ref(item) });

  const defaultTitle =
    bookSlug === null
      ? (engine?.title ?? engineSlug)
      : (catalogue.bookTitles.get(`${engineSlug}|${bookSlug}`) ?? bookSlug);
  return {
    appKey: appKey(engineSlug, bookSlug),
    appId: appId(engineSlug, bookSlug, langCode),
    engineSlug,
    bookSlug,
    state,
    title: savedTitle === '' ? defaultTitle : savedTitle,
    defaultTitle,
    isDefaultTitle: savedTitle === '',
    order: parts.order,
    packs: packs.map(chosen),
    icon,
    engine: settings?.settings ?? null,
    problems,
    visible: state === 'on' && problems.length === 0,
  };
};

/**
 * The app list of one language from loaded inputs (spec 029). Pure: no reads, no writes, no clock. Unknown language →
 * empty list. The language's status plays no part.
 */
export function assembleLanguageApps(inputs: LanguageAppsInputs, langCode: string): LanguageAppList {
  const catalogue = catalogueOf(inputs);
  const enginePacks = group(inputs.enginePacks, (item) => item.engineSlug);
  const corePacks = group(inputs.corePacks, (item) => `${item.engineSlug}|${item.bookSlug}`);
  const overrides = new Map<string, LanguageAppOverrideRecord>(
    inputs.overrides.filter((row) => row.langCode === langCode).map((row) => [row.appKey, row]),
  );
  const langPacks = group(
    inputs.langPacks.filter((item) => item.langCode === langCode),
    (item) => `${item.engineSlug}|${item.bookSlug}`,
  );

  const apps: LanguageApp[] = [];
  for (const versions of langPacks.values()) {
    const lang = pickLiveVersion(versions);
    if (lang === undefined) continue;
    const engineSlug = lang.engineSlug;
    const bookSlug = lang.bookSlug === '' ? null : lang.bookSlug;
    // Overrides (spec 029): state, a non-blank title and a saved order. A row without a language pack makes no app.
    const override = overrides.get(appKey(engineSlug, bookSlug));
    apps.push(
      describeApp(catalogue, langCode, {
        engineSlug,
        bookSlug,
        engine: { item: pickLiveVersion(enginePacks.get(engineSlug) ?? []) },
        core: { item: bookSlug === null ? undefined : pickLiveVersion(corePacks.get(`${engineSlug}|${bookSlug}`) ?? []) },
        lang: { item: lang },
        state: override?.state ?? 'on',
        savedTitle: override?.title?.trim() ?? '',
        order: override?.sortOrder ?? null,
      }),
    );
  }

  apps.sort(byListOrder);
  return { langCode, apps, visibleCount: apps.filter((app) => app.visible).length };
}

/**
 * The apps of a manifest's entries (#121): one per entry, in position order, with the packs the entry pins (looked up
 * by id in the loaded inputs), state `on`/`off` from `enabled`, and the problems of {@link assembleLanguageApps} plus
 * `pinned-version-missing` for a pinned id with no item. Pure, like the automatic list.
 */
export function assembleManifestApps(
  inputs: LanguageAppsInputs,
  langCode: string,
  entries: readonly ManifestEntryPins[],
): LanguageAppList {
  const catalogue = catalogueOf(inputs);
  const items = new Map(
    [...inputs.enginePacks, ...inputs.corePacks, ...inputs.langPacks.filter((item) => item.langCode === langCode)].map((item) => [item.id, item]),
  );
  const slot = (id: string | null): Slot => {
    if (id === null) return { item: undefined };
    const item = items.get(id);
    return item === undefined ? { item, missingId: id } : { item };
  };
  const apps = [...entries]
    .sort((a, b) => a.position - b.position)
    .map((entry) =>
      describeApp(catalogue, langCode, {
        engineSlug: entry.engineSlug,
        bookSlug: entry.bookSlug === '' ? null : entry.bookSlug,
        engine: slot(entry.engineItemId),
        core: slot(entry.coreItemId),
        lang: slot(entry.langItemId),
        state: entry.enabled ? 'on' : 'off',
        savedTitle: entry.title?.trim() ?? '',
        order: entry.position,
      }),
    );
  return { langCode, apps, visibleCount: apps.filter((app) => app.visible).length };
}

/** Each pack with the newest version of its part (#121): the one live-version rule over the part's versions. */
const withNewest = (inputs: LanguageAppsInputs, langCode: string, app: LanguageApp): LanguageApp => {
  const versionsOf = (pack: ChosenPack): ContentItemRecord[] => {
    if (pack.kind === 'engine') return inputs.enginePacks.filter((item) => item.engineSlug === app.engineSlug);
    const book = app.bookSlug ?? '';
    const pool = pack.kind === 'core' ? inputs.corePacks : inputs.langPacks.filter((item) => item.langCode === langCode);
    return pool.filter((item) => item.engineSlug === app.engineSlug && item.bookSlug === book);
  };
  return {
    ...app,
    packs: app.packs.map((pack) => {
      const newest = pickLiveVersion(versionsOf(pack));
      return newest === undefined ? pack : { ...pack, newest: { id: newest.id, version: newest.version } };
    }),
  };
};

/**
 * The app list Publish, the preview, the Apps tab and every other reader see (#121 T018): the published manifest's
 * games in position order, with the versions they pin, then the games that have a language pack in the language and
 * are not in the manifest, as `removed` (described as the automatic list describes them with no override row: their
 * default title, no saved order, by title then key; #124). A language
 * without a manifest lists only those. Each pack carries the newest version of its part. Pure.
 */
export function assemblePublishedApps(
  inputs: LanguageAppsInputs,
  langCode: string,
  manifest: PublishedManifest | undefined,
): LanguageAppList {
  const entries = manifest?.entries ?? [];
  const games = assembleManifestApps(inputs, langCode, entries).apps;
  const taken = new Set(games.map((app) => app.appKey));
  // #124: described without the old override rows (nothing writes them any more): default title, no saved order.
  const removed = assembleLanguageApps({ ...inputs, overrides: [] }, langCode)
    .apps.filter((app) => !taken.has(app.appKey))
    .map((app): LanguageApp => ({ ...app, state: 'removed', visible: false }));
  const apps = [...games, ...removed].map((app) => withNewest(inputs, langCode, app));
  return {
    langCode,
    apps,
    visibleCount: apps.filter((app) => app.visible).length,
    manifest: manifest === undefined ? null : { id: manifest.id, version: manifest.version, state: manifest.state },
  };
}
