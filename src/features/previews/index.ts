import { createPreviewsService, type PreviewsServiceDeps } from './previews.service';
import type { Preview } from './previews.types';

export type { PreviewRecord, PreviewsRepository } from './previews.repository';
export { createMockPreviewsRepository } from './previews.repository.mock';
export type { Preview } from './previews.types';

export interface PreviewsModule {
  /** Used by content-items for POST /api/content-items/:id/previews. */
  create: (itemId: string, channel: 'development' | 'production') => Promise<Preview>;
}

/** Composition root for previews. */
export function previewsModule(deps: PreviewsServiceDeps): PreviewsModule {
  const service = createPreviewsService(deps);
  return { create: service.create };
}
