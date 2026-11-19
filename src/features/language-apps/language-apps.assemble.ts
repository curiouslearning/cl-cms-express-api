import type { ContentItemRecord } from '@/features/content-items';
import type { EngineRecord } from '@/features/engines';
import { USER_TYPES, appId, appKey, iconPath, type UserType } from '@/features/v2-format';
import { compareText } from '@/shared/data/collation';
import type { LanguageAppsInputs } from './language-apps.inputs';
import { pickLiveVersion } from './language-apps.live-version';
import type {
  AppEngineSettings,
  AppIcon,
  ChosenPack,
  LanguageApp,
  LanguageAppList,
} from './language-apps.types';

const chosen = (item: ContentItemRecord): ChosenPack => ({
  id: item.id,
  kind: item.kind,
  version: item.version,
  size: item.packBytes,
});

const iconOf = (item: ContentItemRecord): AppIcon | null =>
  item.iconBytes === null || item.iconSha256 === null
    ? null
    : { path: iconPath(item.id), size: item.iconBytes, sha256: item.iconSha256 };

const isUserType = (value: string): value is UserType => (USER_TYPES as readonly string[]).includes(value);

/** The engine's URL template filled with the language (and book); a reason when it cannot be (research R15). */
export function fillUrl(template: string, langCode: string, bookSlug: string | null): { url: string } | { reason: string } {
  let url = template.replaceAll('{lang}', langCode);
  if (bookSlug !== null) url = url.replaceAll('{book}', bookSlug);
  if (url.includes('{book}')) return { reason: '{book} is not filled: the app has no book' };
  if (url.includes('{') || url.includes('}')) return { reason: 'the URL template has an unknown placeholder' };
  try {
    const { protocol } = new URL(url);
    if (protocol === 'http:' || protocol === 'https:') return { url };
  } catch {
    // Not an absolute URL: reported below.
  }
  return { reason: 'not an absolute http(s) URL' };
}

const engineSettings = (
  engine: EngineRecord,
  langCode: string,
  bookSlug: string | null,
): { settings: AppEngineSettings } => {
  const userType = isUserType(engine.userType) ? engine.userType : null;
  const filled = fillUrl(engine.urlTemplate, langCode, bookSlug);
  return {
    settings: {
      orientation: engine.orientation,
      userType,
      cacheable: engine.cacheable,
      urlTemplate: engine.urlTemplate,
      url: 'url' in filled ? filled.url : null,
    },
  };
};

/** List order (spec 029 FR-008): title (fixed collation), then app key. */
export const byListOrder = (a: LanguageApp, b: LanguageApp): number => {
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

    const settings = engine === undefined ? undefined : engineSettings(engine, langCode, bookSlug);

    const defaultTitle =
      bookSlug === null
        ? (engine?.title ?? engineSlug)
        : (bookTitles.get(`${engineSlug}|${bookSlug}`) ?? bookSlug);

    apps.push({
      appKey: key,
      appId: appId(engineSlug, bookSlug, langCode),
      engineSlug,
      bookSlug,
      state: 'on',
      title: defaultTitle,
      defaultTitle,
      isDefaultTitle: true,
      order: null,
      packs: packs.map(chosen),
      icon,
      engine: settings?.settings ?? null,
      problems: [],
      visible: true,
    });
  }

  apps.sort(byListOrder);
  return { langCode, apps, visibleCount: apps.filter((app) => app.visible).length };
}
