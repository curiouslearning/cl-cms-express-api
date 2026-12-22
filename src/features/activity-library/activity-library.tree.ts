import type { ContentItemRecord } from '@/features/content-items';
import type { CoreRecord, EngineRecord, EnginesRepository } from '@/features/engines';
import { pickLiveVersion } from '@/features/language-apps';
import { compareText } from '@/shared/data/collation';
import type { ActivityBook, ActivityEngine, ActivityKind, ActivityLanguage, TierSummary, TierVersion } from './activity-library.types';

type SlugReservationRecord = Awaited<ReturnType<EnginesRepository['findEngineSlugReservations']>>[number];
type CoreSlugReservationRecord = Awaited<ReturnType<EnginesRepository['findCoreSlugReservations']>>[number];

/** Everything the tree is built from: one read of each source. */
export interface LibrarySources {
  engines: readonly EngineRecord[];
  cores: readonly CoreRecord[];
  engineSlugs: readonly SlugReservationRecord[];
  coreSlugs: readonly CoreSlugReservationRecord[];
  items: readonly ContentItemRecord[];
  /** Display name by language code. */
  languageNames: ReadonlyMap<string, string>;
}

/** A language tier with all its versions, newest first. */
export interface LanguageNode {
  langCode: string;
  languageDisplayName: string | null;
  versions: TierVersion[];
}

export interface BookNode {
  slug: string;
  title: string;
  record: CoreRecord | undefined;
  versions: TierVersion[];
  languages: LanguageNode[];
}

export interface EngineNode {
  slug: string;
  title: string;
  kind: ActivityKind;
  record: EngineRecord | undefined;
  versions: TierVersion[];
  books: BookNode[];
  languages: LanguageNode[];
}

/** A stored content item as a tier version. */
export const versionOf = (item: ContentItemRecord): TierVersion => ({
  id: item.id,
  version: item.version,
  versionNotes: item.versionNotes,
  size: item.size,
  packBytes: item.packBytes,
  fileCount: item.packFileCount,
  hasIcon: item.iconStorageKey !== null,
  uploadedBy: item.uploadedBy,
  createdAt: item.createdAt.toISOString(),
});

/**
 * For display, newest first (highest version). Which one is the tier's newest is `pickLiveVersion`'s call, not this
 * order's.
 */
const versionsOf = (items: readonly ContentItemRecord[]): TierVersion[] => items.map(versionOf).sort((a, b) => b.version - a.version);

/**
 * The count, and the newest version (the highest), picked by `pickLiveVersion` (T010). A Publish ships the version each
 * language manifest pins instead (#121).
 */
export const summaryOf = (versions: readonly TierVersion[]): TierSummary => ({
  count: versions.length,
  newest: pickLiveVersion(versions) ?? null,
});

/** The API's shared text order (`compareText`) on the shown text, ties broken by the stable key in plain order. */
const byText =
  <T>(text: (value: T) => string, key: (value: T) => string) =>
  (a: T, b: T): number =>
    compareText(text(a), text(b)) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

const byTitle = byText<{ title: string; slug: string }>(
  (value) => value.title,
  (value) => value.slug,
);
const byLanguage = byText<LanguageNode>(
  (value) => value.languageDisplayName ?? value.langCode,
  (value) => value.langCode,
);

const languagesOf = (items: readonly ContentItemRecord[], names: ReadonlyMap<string, string>): LanguageNode[] => {
  const codes = [...new Set(items.map((item) => item.langCode))];
  return codes
    .map((langCode) => ({
      langCode,
      languageDisplayName: names.get(langCode) ?? null,
      versions: versionsOf(items.filter((item) => item.langCode === langCode)),
    }))
    .sort(byLanguage);
};

/** Rows by key, each group in input order. */
const groupBy = <T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  return groups;
};

/**
 * The engines with every tier's versions (CLT-132 data model "Rules"): engine records, reserved slugs and uploads,
 * each once; its books (core records, reserved core slugs and uploads under a book slug) and its engine-level
 * languages, whatever its kind. Sorted: engines and books by title, languages by name. Pure.
 */
export function organize(sources: LibrarySources): EngineNode[] {
  const records = new Map(sources.engines.map((record) => [record.slug, record]));
  const slugs = new Set([
    ...records.keys(),
    ...sources.engineSlugs.map((reservation) => reservation.slug),
    ...sources.items.map((item) => item.engineSlug),
  ]);
  // Grouped once by engine, so each engine looks only at its own rows.
  const itemsOf = groupBy(sources.items, (item) => item.engineSlug);
  const coresOf = groupBy(sources.cores, (core) => core.engineSlug);
  const coreSlugsOf = groupBy(sources.coreSlugs, (reservation) => reservation.engineSlug);
  return [...slugs]
    .map((slug): EngineNode => {
      const record = records.get(slug);
      const items = itemsOf.get(slug) ?? [];
      const cores = coresOf.get(slug) ?? [];
      const coreSlugs = coreSlugsOf.get(slug) ?? [];
      const hasBooks = cores.length > 0 || coreSlugs.length > 0 || items.some((item) => item.bookSlug !== '');
      const kind: ActivityKind = (record?.hasCoreLevel ?? hasBooks) ? 'book-player' : 'game';
      const coreRecords = new Map(cores.map((core) => [core.slug, core]));
      const bookSlugs = new Set([
        ...coreRecords.keys(),
        ...coreSlugs.map((reservation) => reservation.slug),
        ...items.filter((item) => item.bookSlug !== '').map((item) => item.bookSlug),
      ]);
      // Every tier is listed whatever the kind says: an engine re-uploaded with another core level keeps its earlier
      // uploads, and the app lists (spec 029) still build apps from them (review T007).
      const books = [...bookSlugs]
        .map((bookSlug): BookNode => {
          const core = coreRecords.get(bookSlug);
          const ofBook = items.filter((item) => item.bookSlug === bookSlug);
          return {
            slug: bookSlug,
            title: core?.title ?? bookSlug,
            record: core,
            versions: versionsOf(ofBook.filter((item) => item.kind === 'core')),
            languages: languagesOf(
              ofBook.filter((item) => item.kind === 'lang'),
              sources.languageNames,
            ),
          };
        })
        .sort(byTitle);
      return {
        slug,
        title: record?.title ?? slug,
        kind,
        record,
        versions: versionsOf(items.filter((item) => item.kind === 'engine')),
        books,
        languages: languagesOf(
          items.filter((item) => item.kind === 'lang' && item.bookSlug === ''),
          sources.languageNames,
        ),
      };
    })
    .sort(byTitle);
}

const languageOf = (node: LanguageNode): ActivityLanguage => ({
  langCode: node.langCode,
  languageDisplayName: node.languageDisplayName,
  lang: summaryOf(node.versions),
});

export const bookOf = (node: BookNode): ActivityBook => ({
  slug: node.slug,
  title: node.title,
  initialized: node.record !== undefined,
  core: summaryOf(node.versions),
  languages: node.languages.map(languageOf),
});

/** An engine node as the tree shows it: counts and newest versions only. */
export const engineOf = (node: EngineNode): ActivityEngine => ({
  slug: node.slug,
  title: node.title,
  kind: node.kind,
  initialized: node.record !== undefined,
  engine: summaryOf(node.versions),
  books: node.books.map(bookOf),
  languages: node.languages.map(languageOf),
});
