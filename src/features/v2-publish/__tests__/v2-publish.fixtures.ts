// Test builders for spec 031 (not a *.steps.ts file: Jest only runs it through the step files that import it).
// `v2-publish.snapshot.ts` is left free for T7's loadV2Snapshot.
import type { ContentItemRecord, ContentKind } from '@/features/content-items';
import type { EngineRecord } from '@/features/engines';
import {
  assembleLanguageApps,
  type AppState,
  type LanguageApp,
  type LanguageAppList,
  type LanguageAppsInputs,
} from '@/features/language-apps';
import type { LanguageRecord } from '@/features/languages';
import { appId, appKey, iconPath, type Orientation } from '@/features/v2-format';
import type { V2Snapshot, V2SnapshotLanguage, V2SnapshotLanguageFields } from '../v2-publish.types';

export type Row = Record<string, string>;

export const cell = (row: Row, name: string): string => (row[name] ?? '').trim();

/** A cell's value when the column exists (even empty), else the fallback. */
const column = (row: Row, name: string, fallback: string): string => (name in row ? cell(row, name) : fallback);

export const DEFAULT_REVISION = 1;
export const DEFAULT_PUBLISHED_AT = '2026-11-20T09:30:00.000Z';

const TEMPLATES: Record<string, string> = {
  ftm: 'https://apps.curiouslearning.org/ftm/?cr_lang={lang}',
  crwp: 'https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}',
};
const ORIENTATIONS: Record<string, Orientation> = { ftm: 'landscape', crwp: 'portrait' };
const TITLES: Record<string, string> = { ftm: 'Feed The Monster', crwp: 'Curious Reader' };
const SHA = 'a'.repeat(64);

const capitalised = (code: string): string => code.charAt(0).toUpperCase() + code.slice(1);

/** The seven language fields; `code` and `status` from the row, the rest defaulted from the code. */
export const language = (row: Row): V2SnapshotLanguageFields => {
  const code = cell(row, 'code');
  const englishName = column(row, 'englishName', capitalised(code));
  return {
    code,
    status: (column(row, 'status', 'active') || 'active') as LanguageRecord['status'],
    displayName: column(row, 'name', englishName),
    displayNameNative: column(row, 'nativeName', englishName),
    languageInEnglishName: englishName,
    script: (column(row, 'script', 'Latin') || 'Latin') as LanguageRecord['script'],
    direction: (column(row, 'direction', 'ltr') || 'ltr') as LanguageRecord['direction'],
  };
};

export interface AppSpec {
  lang: string;
  engine: string;
  book?: string | null;
  title?: string;
  state?: AppState;
  blocked?: boolean;
}

/**
 * A `LanguageApp` as the spec 029 builder gives it: visible (packs with sizes, icon, engine settings with a filled URL)
 * unless its state is not `on` or it is blocked (problem `missing-icon`, no icon).
 */
export const app = ({ lang, engine, book = null, title, state = 'on', blocked = false }: AppSpec): LanguageApp => {
  const key = appKey(engine, book);
  const langPackId = ['lang', engine, book ?? '', lang].filter((part) => part !== '').join('-');
  const template = TEMPLATES[engine] ?? `https://apps.curiouslearning.org/${engine}/?lang={lang}`;
  let url = template.replaceAll('{lang}', lang);
  if (book !== null) url = url.replaceAll('{book}', book);
  const defaultTitle = book === null ? (TITLES[engine] ?? engine) : capitalised(book);
  const packs: LanguageApp['packs'] = [
    { kind: 'engine', id: `engine-${engine}`, version: 1, size: 300 },
    ...(book === null ? [] : [{ kind: 'core' as const, id: `core-${engine}-${book}`, version: 1, size: 200 }]),
    { kind: 'lang', id: langPackId, version: 1, size: 100 },
  ];
  return {
    appKey: key,
    appId: appId(engine, book, lang),
    engineSlug: engine,
    bookSlug: book,
    state,
    title: title === undefined || title === '' ? defaultTitle : title,
    defaultTitle,
    isDefaultTitle: title === undefined || title === '' || title === defaultTitle,
    order: null,
    packs,
    icon: blocked ? null : { path: iconPath(langPackId), size: 1000, sha256: SHA },
    engine: {
      orientation: ORIENTATIONS[engine] ?? 'auto',
      userType: 'child',
      cacheable: true,
      urlTemplate: template,
      url,
    },
    problems: blocked ? [{ code: 'missing-icon', pack: { id: langPackId, kind: 'lang', version: 1 } }] : [],
    visible: state === 'on' && !blocked,
  };
};

export const appFromRow = (row: Row): LanguageApp => {
  const book = cell(row, 'book');
  const state = cell(row, 'state');
  return app({
    lang: cell(row, 'lang'),
    engine: cell(row, 'engine'),
    book: book === '' ? null : book,
    title: cell(row, 'title'),
    state: (state === '' ? 'on' : state) as AppState,
    blocked: cell(row, 'blocked') === 'yes',
  });
};

export const appList = (langCode: string, apps: LanguageApp[]): LanguageAppList => ({
  langCode,
  apps,
  visibleCount: apps.filter((item) => item.visible).length,
});

/** A snapshot from language rows and app rows (each app goes to the list of its `lang`). */
export const snapshot = (
  languageRows: Row[],
  appRows: Row[],
  revision = DEFAULT_REVISION,
  publishedAt = DEFAULT_PUBLISHED_AT,
): V2Snapshot => ({
  revision,
  publishedAt,
  languages: languageRows.map((row): V2SnapshotLanguage => {
    const fields = language(row);
    return {
      language: fields,
      apps: appList(
        fields.code,
        appRows.filter((appRow) => cell(appRow, 'lang') === fields.code).map(appFromRow),
      ),
    };
  }),
});

// ---- inputs for the real spec 029 builder (US1.15) ----

const pack = (kind: ContentKind, engineSlug: string, bookSlug: string, langCode: string, bytes: number): ContentItemRecord => {
  const id = [kind, engineSlug, bookSlug, langCode].filter((part) => part !== '').join('-');
  return {
    id,
    kind,
    engineSlug,
    bookSlug,
    langCode,
    version: 1,
    status: 'production',
    filename: `${id}.zip`,
    size: 1,
    storageKey: `zips/${id}.zip`,
    iconStorageKey: null,
    versionNotes: '',
    uploadedBy: null,
    promotedBy: null,
    promotedAt: null,
    demotedBy: null,
    demotedAt: null,
    lastPromotedBy: null,
    lastPromotedAt: null,
    createdAt: new Date('2026-11-19T10:00:00.000Z'),
    packBytes: bytes,
    packFileCount: 1,
    iconBytes: kind === 'lang' ? 1000 : null,
    iconSha256: kind === 'lang' ? SHA : null,
    sha256: null,
    uploadedRole: null,
  };
};

const engineRecord = (slug: string): EngineRecord => ({
  slug,
  title: TITLES[slug] ?? slug,
  urlTemplate: TEMPLATES[slug] ?? '',
  userType: 'child',
  hasCoreLevel: slug === 'crwp',
  orientation: ORIENTATIONS[slug] ?? 'auto',
  cacheable: true,
  createdAt: new Date('2026-03-01T10:00:00.000Z'),
});

/**
 * `langCode`'s app list from the real builder: ftm (two-tier) and crwp:the-cat (three-tier), every pack ready with an
 * icon, and an override on `overrideKey` with `title` and sort order 1 (the other app has no saved order).
 */
export const builtAppList = (langCode: string, overrideKey: string, title: string): LanguageAppList => {
  const inputs: LanguageAppsInputs = {
    langPacks: [pack('lang', 'ftm', '', langCode, 100), pack('lang', 'crwp', 'the-cat', langCode, 110)],
    enginePacks: [pack('engine', 'ftm', '', '', 300), pack('engine', 'crwp', '', '', 310)],
    corePacks: [pack('core', 'crwp', 'the-cat', '', 200)],
    engines: [engineRecord('ftm'), engineRecord('crwp')],
    cores: [{ engineSlug: 'crwp', slug: 'the-cat', title: 'The Cat', createdAt: new Date('2026-03-02T10:00:00.000Z') }],
    overrides: [
      {
        langCode,
        appKey: overrideKey,
        state: 'on',
        title,
        sortOrder: 1,
        updatedBy: 'editor@example.org',
        updatedAt: new Date('2026-11-19T10:00:00.000Z'),
      },
    ],
  };
  return assembleLanguageApps(inputs, langCode);
};
