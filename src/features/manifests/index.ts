import type { Router } from 'express';
import { createManifestsRouter } from './manifests.routes';
import { createManifestsService, type ManifestsService, type ManifestsServiceDeps } from './manifests.service';

export type { ManifestRecord, ManifestsRepository } from './manifests.repository';
export { createMockManifestsRepository } from './manifests.repository.mock';
export { createPostgresManifestsRepository, seedManifests } from './manifests.repository.postgres';
export { manifestsTable } from './manifests.schema';
export type { Manifest, ManifestEntry, ManifestSummary } from './manifests.types';

export interface ManifestsModule {
  router: Router;
  /** Used by users to validate auto-add targets. */
  exists: (id: string) => Promise<boolean>;
  /** Used by users as the default auto-add target. */
  allDevelopmentId: () => Promise<string | null>;
  /** Used by uploads: adds a language tile to the uploader's auto-add manifest. */
  addDevelopmentEntry: ManifestsService['addDevelopmentEntry'];
  /** Run at start-up and after every content change. */
  reconcileAllDevelopment: () => Promise<{ changed: boolean; entryCount: number }>;
  /** Used by content-items so cleanup never deletes a pinned version. */
  pinnedVersions: () => Promise<Set<string>>;
}

/** Composition root for the manifests feature. */
export function manifestsModule(deps: ManifestsServiceDeps): ManifestsModule {
  const service = createManifestsService(deps);
  return { router: createManifestsRouter(service), exists: service.exists, allDevelopmentId: service.allDevelopmentId,
    reconcileAllDevelopment: service.reconcileAllDevelopment,
    addDevelopmentEntry: service.addDevelopmentEntry,
    pinnedVersions: service.pinnedVersions };
}
