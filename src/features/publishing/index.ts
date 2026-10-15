import type { Router } from 'express';
import { createPublishingRouter } from './publishing.routes';
import { createPublishingService, type PublishingServiceDeps } from './publishing.service';

export type { DeliveryRecord, PublishingRepository } from './publishing.repository';
export { createMockPublishingRepository } from './publishing.repository.mock';
export { createPostgresPublishingRepository, seedPublishing } from './publishing.repository.postgres';
export { publishingStateTable } from './publishing.schema';
export type { ChangeReport, DeliveryStatus, PublishState, RebuildState } from './publishing.types';

export interface PublishingModule {
  router: Router;
  /** Called by other features after an editorial change. */
  scheduleRebuild: (reason: string) => Promise<void>;
  /** Base URL of the PUBLIC bucket. */
  publicBaseUrl: () => Promise<string>;
}

/** Composition root for the publishing feature. */
export function publishingModule(deps: PublishingServiceDeps): PublishingModule {
  const service = createPublishingService(deps);
  return {
    router: createPublishingRouter(service),
    scheduleRebuild: service.scheduleRebuild,
    publicBaseUrl: service.publicBaseUrl,
  };
}
