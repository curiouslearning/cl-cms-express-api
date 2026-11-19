import type { ContentItemRecord } from '@/features/content-items';
import type { EngineRecord } from '@/features/engines';
import { APP_URL_PATTERN, USER_TYPES, appId, appKey, iconPath, type UserType } from '@/features/v2-format';
import { compareText } from '@/shared/data/collation';
import type { LanguageAppsInputs } from './language-apps.inputs';
import { pickLiveVersion } from './language-apps.live-version';
import type { LanguageAppOverrideRecord } from './language-apps.repository';
import type {
  AppEngineSettings,
  AppIcon,
  AppProblem,
  ChosenPack,
  LanguageApp,
  LanguageAppList,
  PackRef,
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

/**
 * The app list of one language from loaded inputs (spec 029). Pure: no reads, no writes, no clock. Unknown language →
 * empty list. The language's status plays no part.
 */
export function assembleLanguageApps(inputs: LanguageAppsInputs, langCode: string): LanguageAppList {
  const engines = new Map(inputs.engines.map((engine) => [engine.slug, engine]));
  const bookTitles = new Map(inputs.cores.map((core) => [`${core.engineSlug}|${core.slug}`, core.title]));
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
    const key = appKey(engineSlug, bookSlug);
    const engine = engines.get(engineSlug);
    const enginePack = pickLiveVersion(enginePacks.get(engineSlug) ?? []);
    const corePack = bookSlug === null ? undefined : pickLiveVersion(corePacks.get(`${engineSlug}|${bookSlug}`) ?? []);
    const packs = [enginePack, corePack, lang].filter((item): item is ContentItemRecord => item !== undefined);
    const icon = iconOf(lang);

    // Problems in a fixed order (spec 029 FR-004): runtime, engine settings, book pack, icon, packs not ready.
    const problems: AppProblem[] = [];
    if (engine === undefined) problems.push({ code: 'missing-runtime', missing: 'engine-record' });
    else if (enginePack === undefined) problems.push({ code: 'missing-runtime', missing: 'engine-pack' });
    const settings = engine === undefined ? undefined : engineSettings(engine, langCode, bookSlug);
    problems.push(...(settings?.problems ?? []));
    if (bookSlug !== null && corePack === undefined) problems.push({ code: 'missing-book-pack', bookSlug });
    if (icon === null) problems.push({ code: 'missing-icon', pack: ref(lang) });
    for (const item of packs) if (item.packBytes === null) problems.push({ code: 'pack-not-ready', pack: ref(item) });

    const defaultTitle =
      bookSlug === null
        ? (engine?.title ?? engineSlug)
        : (bookTitles.get(`${engineSlug}|${bookSlug}`) ?? bookSlug);
    // Overrides (spec 029): state, a non-blank title and a saved order. A row without a language pack makes no app.
    const override = overrides.get(key);
    const savedTitle = override?.title?.trim() ?? '';
    const state = override?.state ?? 'on';

    apps.push({
      appKey: key,
      appId: appId(engineSlug, bookSlug, langCode),
      engineSlug,
      bookSlug,
      state,
      title: savedTitle === '' ? defaultTitle : savedTitle,
      defaultTitle,
      isDefaultTitle: savedTitle === '',
      order: override?.sortOrder ?? null,
      packs: packs.map(chosen),
      icon,
      engine: settings?.settings ?? null,
      problems,
      visible: state === 'on' && problems.length === 0,
    });
  }

  apps.sort(byListOrder);
  return { langCode, apps, visibleCount: apps.filter((app) => app.visible).length };
}
