import type { ContentItemRecord, ContentKind } from '@/features/content-items';
import type { CoreRecord, EngineRecord } from '@/features/engines';
import type { LanguageAppsInputs } from '@/features/language-apps';
import type { GameManifestEntryRecord } from '../game-manifests.repository';

type Row = Record<string, string>;

export const cell = (row: Row, name: string): string => (row[name] ?? '').trim();

export const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/** Default pack id: `<kind>-<engine>[-<book>][-<lang>]-v<version>` (as the language apps scenarios). */
export const packId = (kind: string, engine: string, book: string, lang: string, version: string): string =>
  [kind, engine, book, lang].filter((part) => part !== '').join('-') + `-v${version}`;

/** A content item from a table row: kind, engine, book, lang, version, ready (yes = stored) and icon (yes/no). */
export const packRecord = (row: Row): ContentItemRecord => {
  const kind = cell(row, 'kind') as ContentKind;
  const engineSlug = cell(row, 'engine');
  const bookSlug = cell(row, 'book');
  const langCode = cell(row, 'lang');
  const version = cell(row, 'version');
  const id = cell(row, 'id') || packId(kind, engineSlug, bookSlug, langCode, version);
  const ready = cell(row, 'ready') !== 'no';
  const icon = kind === 'lang' && cell(row, 'icon') !== 'no';
  return {
    id,
    kind,
    engineSlug,
    bookSlug,
    langCode,
    version: Number(version),
    status: 'development',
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
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    packBytes: ready ? 100 : null,
    packFileCount: ready ? 1 : null,
    iconBytes: icon ? 10 : null,
    iconSha256: icon ? 'abc' : null,
    sha256: null,
    uploadedRole: null,
  };
};

export const ENGINES: EngineRecord[] = [
  {
    slug: 'ftm',
    title: 'Feed The Monster',
    urlTemplate: 'https://apps.curiouslearning.org/ftm/?cr_lang={lang}',
    userType: 'child',
    hasCoreLevel: false,
    orientation: 'landscape',
    cacheable: true,
    createdAt: new Date('2026-03-01T10:00:00.000Z'),
  },
  {
    slug: 'crwp',
    title: 'Curious Reader',
    urlTemplate: 'https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}',
    userType: 'child',
    hasCoreLevel: true,
    orientation: 'portrait',
    cacheable: true,
    createdAt: new Date('2026-03-02T10:00:00.000Z'),
  },
];

export const CORES: CoreRecord[] = [
  { engineSlug: 'crwp', slug: 'the-cat', title: 'The Cat', createdAt: new Date('2026-03-02T11:00:00.000Z') },
  { engineSlug: 'crwp', slug: 'the-dog', title: 'The Dog', createdAt: new Date('2026-03-02T11:00:00.000Z') },
];

/** Loaded inputs holding these packs, the two engines and their books, and no override. */
export const inputsOf = (packs: ContentItemRecord[]): LanguageAppsInputs => ({
  langPacks: packs.filter((item) => item.kind === 'lang'),
  enginePacks: packs.filter((item) => item.kind === 'engine'),
  corePacks: packs.filter((item) => item.kind === 'core'),
  engines: ENGINES,
  cores: CORES,
  overrides: [],
});

/**
 * An entry from a table row: appKey, position (default: its row number), engine/core/lang pins (`-` = none; empty =
 * the v1 pack of the slot), title, enabled.
 */
export const entryOf = (manifestId: string, langCode: string, row: Row, index: number): GameManifestEntryRecord => {
  const appKey = cell(row, 'appKey');
  const [engineSlug = '', bookSlug = ''] = appKey.split(':');
  const pin = (name: string, fallback: string | null): string | null => {
    const value = cell(row, name);
    if (value === '-') return null;
    return value === '' ? fallback : value;
  };
  return {
    manifestId,
    appKey,
    engineSlug,
    bookSlug,
    position: cell(row, 'position') === '' ? index + 1 : Number(cell(row, 'position')),
    engineItemId: pin('engine', packId('engine', engineSlug, '', '', '1')),
    coreItemId: pin('core', bookSlug === '' ? null : packId('core', engineSlug, bookSlug, '', '1')),
    langItemId: pin('lang', packId('lang', engineSlug, bookSlug, langCode, '1')) ?? '',
    title: cell(row, 'title') === '' ? null : cell(row, 'title'),
    enabled: cell(row, 'enabled') !== 'false',
    updatedAt: new Date('2026-12-16T10:42:00.000Z'),
    updatedBy: 'editor@curiouslearning.org',
  };
};
