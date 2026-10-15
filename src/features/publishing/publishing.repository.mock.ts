import { publishingFixtures } from './publishing.fixtures';
import type { DeliveryRecord, PublishingRepository } from './publishing.repository';
import { applyPublish, applyRebuild } from './publishing.transitions';

/** Deterministic, instant publisher in memory; the rules are in `publishing.transitions.ts`. */
export function createMockPublishingRepository(seed: DeliveryRecord = publishingFixtures()): PublishingRepository {
  const data = structuredClone(seed);

  return {
    delivery: () => Promise.resolve(structuredClone(data)),
    requestRebuild: (request) => Promise.resolve(structuredClone(applyRebuild(data, request))),
    requestPublish: (request) => Promise.resolve(structuredClone(applyPublish(data, request))),
  };
}
