import type { ContentItemsRepository } from '@/features/content-items';
import type { EnginesRepository } from '@/features/engines';
import { engineOf, organize, type EngineNode } from './activity-library.tree';
import type { ActivityLibrary } from './activity-library.types';

/** What the activity library reads (CLT-132); every port is wired in `src/app.ts`. */
export interface ActivityLibraryDeps {
  engines: Pick<EnginesRepository, 'findAll' | 'findCores' | 'findEngineSlugReservations' | 'findCoreSlugReservations'>;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  /** Display name by language code (the languages list). */
  languageNames: () => Promise<ReadonlyMap<string, string>>;
}

export interface ActivityLibraryService {
  /** Every engine, its books and languages, with each tier's count and newest version. Stores nothing. */
  tree: () => Promise<ActivityLibrary>;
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

  return {
    tree: async () => ({ engines: (await load()).map(engineOf) }),
  };
}
