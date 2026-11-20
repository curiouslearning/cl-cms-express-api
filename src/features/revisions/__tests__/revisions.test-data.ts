// Test builders for the revisions service scenarios (not a *.steps.ts file: Jest runs it through the step files).
import type { LanguageApp, LanguageAppList } from '@/features/language-apps';
import type { LanguageRecord } from '@/features/languages';
import { appId, appKey, iconPath, packManifestPath } from '@/features/v2-format';
import type { V2Snapshot, V2SnapshotLanguage } from '@/features/v2-publish';

const SHA = 'a'.repeat(64);
const capitalised = (code: string): string => code.charAt(0).toUpperCase() + code.slice(1);

/** The id of a language's pack: `lang-<engine>[-<book>]-<code>`. */
export const langPackId = (engine: string, lang: string, book: string | null = null): string =>
  ['lang', engine, book ?? '', lang].filter((part) => part !== '').join('-');
export const enginePackId = (engine: string): string => `engine-${engine}`;
export const corePackId = (engine: string, book: string): string => `core-${engine}-${book}`;

export interface AppSpec {
  lang: string;
  engine?: string;
  book?: string | null;
  title?: string;
}

/** A visible `LanguageApp` as the spec 029 builder gives it (packs with sizes, an icon, a filled URL). */
export const visibleApp = ({ lang, engine = 'ftm', book = null, title }: AppSpec): LanguageApp => {
  const langId = langPackId(engine, lang, book);
  const defaultTitle = book === null ? capitalised(engine) : capitalised(book);
  return {
    appKey: appKey(engine, book),
    appId: appId(engine, book, lang),
    engineSlug: engine,
    bookSlug: book,
    state: 'on',
    title: title ?? defaultTitle,
    defaultTitle,
    isDefaultTitle: title === undefined,
    order: null,
    packs: [
      { kind: 'engine', id: enginePackId(engine), version: 1, size: 300 },
      ...(book === null ? [] : [{ kind: 'core' as const, id: corePackId(engine, book), version: 1, size: 200 }]),
      { kind: 'lang', id: langId, version: 1, size: 100 },
    ],
    icon: { path: iconPath(langId), size: 1000, sha256: SHA },
    engine: {
      orientation: 'landscape',
      userType: 'child',
      cacheable: true,
      urlTemplate: `https://apps.curiouslearning.org/${engine}/?lang={lang}`,
      url: `https://apps.curiouslearning.org/${engine}/?lang=${lang}${book === null ? '' : `&book=${book}`}`,
    },
    problems: [],
    visible: true,
  };
};

/** One snapshot language: `status` defaults to active, the names to the capitalised code. */
export const snapshotLanguage = (
  code: string,
  apps: LanguageApp[],
  { status = 'active', nativeName }: { status?: LanguageRecord['status']; nativeName?: string } = {},
): V2SnapshotLanguage => {
  const name = capitalised(code);
  const list: LanguageAppList = { langCode: code, apps, visibleCount: apps.filter((app) => app.visible).length };
  return {
    language: {
      code,
      status,
      displayName: name,
      displayNameNative: nativeName ?? name,
      languageInEnglishName: name,
      script: 'Latin',
      direction: 'ltr',
    },
    apps: list,
  };
};

export const snapshotOf = (languages: V2SnapshotLanguage[], revision: number, publishedAt: string): V2Snapshot => ({
  revision,
  publishedAt,
  languages,
});

/** Every pack manifest and icon an app refers to. */
export const referencedPaths = (app: LanguageApp): string[] => [
  ...app.packs.map((pack) => packManifestPath(pack.id)),
  ...(app.icon ? [app.icon.path] : []),
];
