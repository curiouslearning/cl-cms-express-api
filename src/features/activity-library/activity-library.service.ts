import type { ContentItemsRepository } from '@/features/content-items';
import type { EnginesRepository } from '@/features/engines';
import type { LanguageApp } from '@/features/language-apps';
import type { AppAssetCheck } from '@/features/language-assets';
import { NotFoundError } from '@/shared/http/errors';
import { bookOf, engineOf, organize, type EngineNode } from './activity-library.tree';
import type { ActivityEngineDetail, ActivityLangDetail, ActivityLibrary, RequirementsSummary } from './activity-library.types';

/** What the activity library reads (CLT-132); every port is wired in `src/app.ts`. */
export interface ActivityLibraryDeps {
  engines: Pick<EnginesRepository, 'findAll' | 'findCores' | 'findEngineSlugReservations' | 'findCoreSlugReservations'>;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  /** Display name by language code (the languages list). */
  languageNames: () => Promise<ReadonlyMap<string, string>>;
  /**
   * CLT-129's list for an engine (coreSlug null: the list in force) or a book (its own active list, applied on top of
   * the engine's); null when there is none.
   */
  requirementsOf: (scope: { engineSlug: string; coreSlug: string | null }) => Promise<RequirementsSummary | null>;
  /** The language's app-list entry (spec 029) for an app key (`engine` or `engine:book`); undefined when none. */
  appOf: (langCode: string, appKey: string) => Promise<LanguageApp | undefined>;
  /** CLT-130's check of one app in one language, whatever its state. */
  checkApp: (app: LanguageApp, langCode: string) => Promise<AppAssetCheck>;
}

export interface ActivityLibraryService {
  /** Every engine, its books and languages, with each tier's count and newest version. Stores nothing. */
  tree: () => Promise<ActivityLibrary>;
  /** One engine with every engine and core version, its settings and requirements; NotFoundError when unknown. */
  engine: (slug: string) => Promise<ActivityEngineDetail>;
  /**
   * One lang tier (a game's when `book` is null, else the book's): its versions, the language app and its library check.
   * NotFoundError when the engine is unknown or the tier has no version.
   */
  lang: (engineSlug: string, book: string | null, langCode: string) => Promise<ActivityLangDetail>;
}

export function createActivityLibraryService(deps: ActivityLibraryDeps): ActivityLibraryService {
  /** One read of each source, organized into the tree; for one engine, only that engine's books and uploads (T012). */
  const load = async (slug?: string): Promise<EngineNode[]> => {
    const [engines, cores, engineSlugs, coreSlugs, items, languageNames] = await Promise.all([
      deps.engines.findAll(),
      deps.engines.findCores(slug),
      deps.engines.findEngineSlugReservations(),
      deps.engines.findCoreSlugReservations(slug),
      deps.contentItems.findAll(slug === undefined ? undefined : { engineSlug: slug }),
      deps.languageNames(),
    ]);
    const mine = <T extends { slug: string }>(rows: readonly T[]): readonly T[] => (slug === undefined ? rows : rows.filter((row) => row.slug === slug));
    return organize({ engines: mine(engines), cores, engineSlugs: mine(engineSlugs), coreSlugs, items, languageNames });
  };

  const find = async (slug: string): Promise<EngineNode> => {
    const node = (await load(slug)).find((entry) => entry.slug === slug);
    if (node === undefined) throw new NotFoundError(`Unknown engine "${slug}"`);
    return node;
  };

  return {
    tree: async () => ({ engines: (await load()).map(engineOf) }),
    engine: async (slug) => {
      const node = await find(slug);
      const { record } = node;
      const books = await Promise.all(
        node.books.map(async (book) => ({
          ...bookOf(book),
          versions: book.versions,
          requirements: await deps.requirementsOf({ engineSlug: slug, coreSlug: book.slug }),
        })),
      );
      return {
        ...engineOf(node),
        settings:
          record === undefined
            ? null
            : { orientation: record.orientation, userType: record.userType, cacheable: record.cacheable, urlTemplate: record.urlTemplate },
        versions: node.versions,
        // Every engine's list: CLT-129 checks a book against it plus the book's own list (review T008).
        requirements: await deps.requirementsOf({ engineSlug: slug, coreSlug: null }),
        books,
      };
    },
    lang: async (engineSlug, book, langCode) => {
      const node = await find(engineSlug);
      const bookNode = book === null ? undefined : node.books.find((entry) => entry.slug === book);
      const languages = book === null ? node.languages : (bookNode?.languages ?? []);
      const language = languages.find((entry) => entry.langCode === langCode);
      if (language === undefined) {
        const where = book === null ? `"${engineSlug}"` : `"${engineSlug}" book "${book}"`;
        throw new NotFoundError(`No language pack of ${where} in "${langCode}"`);
      }
      const app = (await deps.appOf(langCode, book === null ? engineSlug : `${engineSlug}:${book}`)) ?? null;
      // No library to check for a language outside the languages list (research R6).
      const known = language.languageDisplayName !== null;
      return {
        engine: { slug: node.slug, title: node.title, kind: node.kind },
        book: bookNode === undefined ? null : { slug: bookNode.slug, title: bookNode.title },
        language: { code: langCode, displayName: language.languageDisplayName },
        versions: language.versions,
        app:
          app === null
            ? null
            : { appKey: app.appKey, state: app.state, title: app.title, visible: app.visible, problems: app.problems, packs: app.packs },
        library: app !== null && known ? await deps.checkApp(app, langCode) : null,
      };
    },
  };
}
