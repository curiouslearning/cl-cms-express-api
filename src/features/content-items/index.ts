import type { Router } from 'express';
import type { EnginesRepository } from '@/features/engines';
import type { Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import { DEFAULT_PACK_LIMITS, type PackLimits } from './content-items.pack-entries';
import { createSemaphore } from './content-items.packs';
import type { ContentItemProvenanceService } from './content-items.provenance';
import { createContentItemsRouter, type CreatePreview, type UploadLimits } from './content-items.routes';
import { createContentItemsService, type ContentItemsServiceDeps } from './content-items.service';
import { createUploadService, type UploadServiceDeps } from './content-items.uploads';

export { activeItems } from './content-items.active';
export { contentItemsTools } from './mcp/content-items.tools';
export type { ContentItemsToolsDeps } from './mcp/content-items.tools';
export { backfillNeedsAttention, backfillPacks, formatBackfillReport } from './content-items.backfill';
export type { BackfillItemReport, BackfillPacksDeps, BackfillReport } from './content-items.backfill';
export type { PackLimits } from './content-items.pack-entries';
/** The public files' cache time (spec 028); the content copy writes packs and icons with it (spec 084). */
export { PACK_CACHE_CONTROL } from './content-items.pack-entries';
export { contentItemBlobs, fixtureZip, solidPng } from './content-items.blobs';
export { logicalKey } from './content-items.repository';
export type { ContentItemRecord, ContentItemsRepository } from './content-items.repository';
export { createMockContentItemsRepository } from './content-items.repository.mock';
export { createPostgresContentItemsRepository, lockContentItemsIn, seedContentItems } from './content-items.repository.postgres';
export { contentItemsTable, contentItemVersionsTable, pendingPackDeletionsTable, uploadClaimsTable } from './content-items.schema';
export type { PendingPackDeletionRecord, PendingPackDeletionsRepository } from './content-items.pending.repository';
export { createMockPendingPackDeletionsRepository } from './content-items.pending.repository.mock';
export { createPostgresPendingPackDeletionsRepository } from './content-items.pending.repository.postgres';
export type { UploadClaimsRepository } from './content-items.claims.repository';
export { createMockUploadClaimsRepository } from './content-items.claims.repository.mock';
export { createPostgresUploadClaimsRepository } from './content-items.claims.repository.postgres';
export { createContentItemProvenance } from './content-items.provenance';
export type { ContentItemProvenanceService } from './content-items.provenance';
export { pinKey } from './content-items.service';
export { CHANNELS } from './content-items.types';
export type { Channel, ContentItem, ContentKind, ContentStatus, PackReferences, PinningManifest } from './content-items.types';

export type { Tile } from './content-items.uploads';
export type { UploadLimits } from './content-items.routes';
export type { UploadResult } from './content-items.types';

export interface ContentItemsModuleDeps extends Omit<ContentItemsServiceDeps, 'engines' | 'objects' | 'logger'> {
  /** Structured logger (the upload logs one `pack extracted` line per extraction). */
  logger?: Pick<Logger, 'info' | 'warn' | 'debug'>;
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
  /** The public content store (extracted packs and icons, spec 028). */
  contentObjects: ObjectStore;
  claims: UploadServiceDeps['claims'];
  languageExists: UploadServiceDeps['languageExists'];
  uploadLimits?: Partial<UploadLimits> | undefined;
  /** PACK_MAX_FILES / PACK_MAX_BYTES (default 2000 files, 300 MiB). */
  packLimits?: Partial<PackLimits> | undefined;
  /** Aborted when the server starts shutting down; running extractions stop and clean up. */
  shutdownSignal?: AbortSignal | undefined;
  /** Where a version came from (Git Issue #58): `createContentItemProvenance` over the other features' ports (app.ts). */
  provenance: ContentItemProvenanceService;
  /** Supplied by the previews feature. */
  createPreview?: CreatePreview;
  /** POC (CLT-129): supplied by the requirements feature (app.ts). */
  readPackage?: UploadServiceDeps['readPackage'];
  /** Git Issue #119: supplied by the apps feature (app.ts). */
  readSchema?: UploadServiceDeps['readSchema'];
}

/** At most this many pack extractions run at once (FR-018); more uploads wait their turn. */
const EXTRACTIONS_AT_ONCE = 2;

const silentLogger: Pick<Logger, 'info' | 'warn' | 'debug'> = {
  info: () => undefined,
  warn: () => undefined,
  debug: () => undefined,
};

/** Composition root for the content-items feature (inventory, lifecycle, uploads, icons). */
export function contentItemsModule({
  languageExists,
  uploadLimits,
  claims,
  createPreview,
  provenance,
  readPackage,
  readSchema,
  contentObjects,
  packLimits,
  shutdownSignal,
  ...deps
}: ContentItemsModuleDeps): Router {
  const service = createContentItemsService({ ...deps, contentObjects });
  const uploads = createUploadService({
    repository: deps.repository,
    objects: deps.objects,
    claims,
    engines: deps.engines,
    languageExists,
    contentObjects,
    logger: deps.logger ?? silentLogger,
    // One per module, so per process in practice (one app per process); not module-level state (constitution VII).
    extractionTurns: createSemaphore(EXTRACTIONS_AT_ONCE),
    packLimits: { ...DEFAULT_PACK_LIMITS, ...packLimits },
    shutdownSignal,
    ...(readPackage ? { readPackage } : {}),
    ...(readSchema ? { readSchema } : {}),
    present: service.present,
    ...(deps.now ? { now: deps.now } : {}),
  });
  return createContentItemsRouter(service, uploads, provenance, uploadLimits, createPreview);
}
