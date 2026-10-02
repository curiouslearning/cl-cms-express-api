import type { Router } from 'express';
import { createContentItemsRouter } from './content-items.routes';
import { createContentItemsService, type ContentItemsServiceDeps } from './content-items.service';

export { activeItems } from './content-items.active';
export { contentItemBlobs, fixtureZip, solidPng } from './content-items.blobs';
export { logicalKey } from './content-items.repository';
export type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
export { createMockContentItemsRepository } from './content-items.repository.mock';
export { pinKey } from './content-items.service';
export { CHANNELS } from './content-items.types';
export type { Channel, ContentItem, ContentKind, ContentStatus } from './content-items.types';

/** Composition root for the content-items feature. */
export function contentItemsModule(deps: ContentItemsServiceDeps): Router {
  return createContentItemsRouter(createContentItemsService(deps));
}
