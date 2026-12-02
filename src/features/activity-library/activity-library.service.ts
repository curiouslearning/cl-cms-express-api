import type { ContentItemsRepository } from '@/features/content-items';
import type { EnginesRepository } from '@/features/engines';
import { NotFoundError } from '@/shared/http/errors';
import { bookOf, engineOf, organize, type EngineNode } from './activity-library.tree';
import type { ActivityEngineDetail, ActivityLibrary, RequirementsSummary } from './activity-library.types';

/** What the activity library reads (CLT-132); every port is wired in `src/app.ts`. */
export interface ActivityLibraryDeps {
  engines: Pick<EnginesRepository, 'findAll' | 'findCores' | 'findEngineSlugReservations' | 'findCoreSlugReservations'>;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  /** Display name by language code (the languages list). */
  languageNames: () => Promise<ReadonlyMap<string, string>>;
  /** CLT-129's list in force for an engine (coreSlug null) or a book; null when none is. */
  requirementsOf: (scope: { engineSlug: string; coreSlug: string | null }) => Promise<RequirementsSummary | null>;
}

export interface ActivityLibraryService {
  /** Every engine, its books and languages, with each tier's count and newest version. Stores nothing. */
  tree: () => Promise<ActivityLibrary>;
  /** One engine with every engine and core version, its settings and requirements; NotFoundError when unknown. */
  engine: (slug: string) => Promise<ActivityEngineDetail>;
}

export function createActivityLibraryService(deps: ActivityLibraryDeps): ActivityLibraryService {
  /** One read of each source, organized into the tree. */
  const load = async (): Promise<EngineNode[]> => {
    const [engines, cores, engineSlugs, coreSlugs, items, languageNames] = await Promise.all([
      deps.engines.findAll(),
      deps.engines.findCores(),
      deps.engines.findEngineSlugReservations(),
      deps.engines.findCoreSlugReservations(),
      deps.contentItems.findAll(),
      deps.languageNames(),
    ]);
    return organize({ engines, cores, engineSlugs, coreSlugs, items, languageNames });
  };

  const find = async (slug: string): Promise<EngineNode> => {
    const node = (await load()).find((entry) => entry.slug === slug);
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
        requirements: node.kind === 'game' ? await deps.requirementsOf({ engineSlug: slug, coreSlug: null }) : null,
        books,
      };
    },
  };
}
