import type { Router } from 'express';
import type { EnginesRepository } from '@/features/engines';
import type { ObjectStore } from '@/shared/storage/object-store';
import { createContentItemsRouter, type CreatePreview, type UploadLimits } from './content-items.routes';
import { createContentItemsService, type ContentItemsServiceDeps } from './content-items.service';
import { createUploadService, type UploadServiceDeps } from './content-items.uploads';

export { activeItems } from './content-items.active';
export { contentItemBlobs, fixtureZip, solidPng } from './content-items.blobs';
export { logicalKey } from './content-items.repository';
export type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
export { createMockContentItemsRepository } from './content-items.repository.mock';
export { createPostgresContentItemsRepository, seedContentItems } from './content-items.repository.postgres';
export { contentItemsTable, contentItemVersionsTable, uploadClaimsTable } from './content-items.schema';
export type { UploadClaimsRepository } from './content-items.claims.repository';
export { createMockUploadClaimsRepository } from './content-items.claims.repository.mock';
export { createPostgresUploadClaimsRepository } from './content-items.claims.repository.postgres';
export { pinKey } from './content-items.service';
export { CHANNELS } from './content-items.types';
export type { Channel, ContentItem, ContentKind, ContentStatus } from './content-items.types';

export type { Tile } from './content-items.uploads';
export type { UploadLimits } from './content-items.routes';
export type { UploadResult } from './content-items.types';

export interface ContentItemsModuleDeps extends Omit<ContentItemsServiceDeps, 'engines' | 'objects'> {
  engines: Pick<
    EnginesRepository,
    | 'findAll'
    | 'findCores'
    | 'findBySlug'
    | 'findEngineSlugReservations'
    | 'findCoreSlugReservations'
    | 'upsertEngine'
    | 'upsertCore'
  >;
  objects: ObjectStore;
  claims: UploadServiceDeps['claims'];
  languageExists: UploadServiceDeps['languageExists'];
  autoAdd?: UploadServiceDeps['autoAdd'];
  uploadLimits?: Partial<UploadLimits> | undefined;
  /** Supplied by the previews feature. */
  createPreview?: CreatePreview;
  /** POC (CLT-129): supplied by the requirements feature (app.ts). */
  readPackage?: UploadServiceDeps['readPackage'];
}

/** Composition root for the content-items feature (inventory, lifecycle, uploads, icons). */
export function contentItemsModule({
  languageExists,
  autoAdd,
  uploadLimits,
  claims,
  createPreview,
  readPackage,
  ...deps
}: ContentItemsModuleDeps): Router {
  const service = createContentItemsService(deps);
  const uploads = createUploadService({
    repository: deps.repository,
    objects: deps.objects,
    claims,
    engines: deps.engines,
    languageExists,
    ...(autoAdd ? { autoAdd } : {}),
    ...(readPackage ? { readPackage } : {}),
    onContentChange: deps.onChange ?? (() => Promise.resolve()),
    present: service.present,
    ...(deps.now ? { now: deps.now } : {}),
  });
  return createContentItemsRouter(service, uploads, uploadLimits, createPreview);
}
