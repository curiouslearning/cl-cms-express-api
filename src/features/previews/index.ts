import type { Router } from 'express';
import { createPreviewsRouter } from './previews.routes';
import { createPreviewsService, type PreviewsServiceDeps } from './previews.service';
import type { Preview } from './previews.types';

export type { PreviewRecord, PreviewsRepository } from './previews.repository';
export { createMockPreviewsRepository } from './previews.repository.mock';
export { createPostgresPreviewsRepository } from './previews.repository.postgres';
export { previewsTable } from './previews.schema';
export { extractPackage } from './previews.extract';
export type { Preview } from './previews.types';

export interface PreviewsModule {
  /** Used by content-items for POST /api/content-items/:id/previews. */
  create: (itemId: string, channel: 'development' | 'production') => Promise<Preview>;
  /** Mounted at /api/previews (public). */
  router: Router;
}

/** Composition root for previews. */
export function previewsModule(deps: PreviewsServiceDeps): PreviewsModule {
  const service = createPreviewsService(deps);
  return { create: service.create, router: createPreviewsRouter(service) };
}
