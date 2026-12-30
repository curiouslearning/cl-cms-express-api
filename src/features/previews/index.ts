import type { RequestHandler, Router } from 'express';
import { createDraftPreviewsRouter, createPreviewsRouter } from './previews.routes';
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
  /** Mounted at /api/languages (signed-in): a game with the library as it is now (Git Issue #57). */
  drafts: Router;
}

export interface PreviewsModuleDeps extends PreviewsServiceDeps {
  /** The limiter of a draft's gameplay document (wired in app.ts). */
  draftDocumentLimit: RequestHandler;
}

/** Composition root for previews. */
export function previewsModule({ draftDocumentLimit, ...deps }: PreviewsModuleDeps): PreviewsModule {
  const service = createPreviewsService(deps);
  return { create: service.create, router: createPreviewsRouter(service, draftDocumentLimit), drafts: createDraftPreviewsRouter(service) };
}
