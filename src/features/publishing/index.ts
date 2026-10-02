import type { Router } from 'express';
import { createPublishingRouter } from './publishing.routes';
import { createPublishingService, type PublishingServiceDeps } from './publishing.service';

export type { PublishingJobRecord, PublishingRepository } from './publishing.repository';
export { createMockPublishingRepository } from './publishing.repository.mock';
export type { ChangeReport, PublishingJob, PublishingStatus } from './publishing.types';

/** Composition root for the publishing feature. */
export function publishingModule(deps: PublishingServiceDeps): Router {
  return createPublishingRouter(createPublishingService(deps));
}
