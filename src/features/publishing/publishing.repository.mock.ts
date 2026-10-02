import { publishingFixtures } from './publishing.fixtures';
import type { DeliveryRecord, PublishingRepository } from './publishing.repository';

/**
 * Deterministic, instant publisher. A rebuild moves the CMS bucket to the requested revision at
 * once; a publish catches the PUBLIC bucket up to it. While a seeded job is running, new requests
 * are coalesced into it (scheduled / intended revision) instead of refused.
 */
export function createMockPublishingRepository(seed: DeliveryRecord = publishingFixtures()): PublishingRepository {
  const data = structuredClone(seed);

  return {
    delivery: () => Promise.resolve(structuredClone(data)),

    requestRebuild: ({ mode, reason, at }) => {
      const rebuild = data.rebuild;
      rebuild.requestId += 1;
      if (rebuild.running) {
        rebuild.scheduled = true;
        rebuild.pendingReasons.push(reason);
        return Promise.resolve(structuredClone(rebuild));
      }
      const total = data.cms.artifacts;
      Object.assign(rebuild, {
        state: 'current',
        scheduled: false,
        mode,
        pendingReasons: [],
        completionId: rebuild.requestId,
        startedAt: at,
        finishedAt: at,
        error: null,
        lastResult: { ok: true, written: 1, skipped: Math.max(total - 1, 0), deleted: 0, total, ms: 0, errors: [] },
      });
      return Promise.resolve(structuredClone(rebuild));
    },

    requestPublish: ({ at }) => {
      const publish = data.publish;
      publish.intendedRevision = data.rebuild.completionId;
      if (publish.running) return Promise.resolve(structuredClone(publish));
      const copied = publish.intendedRevision - publish.representedRevision;
      const total = data.cms.artifacts;
      Object.assign(publish, {
        state: 'succeeded',
        representedRevision: publish.intendedRevision,
        startedAt: at,
        finishedAt: at,
        failedAt: null,
        error: null,
        lastResult: {
          ok: true,
          copied,
          upToDate: Math.max(total - copied, 0),
          deleted: 0,
          total,
          ms: 0,
          error: null,
          cdnInvalidated: null,
          cdnError: null,
        },
      });
      data.public.artifacts = total;
      data.lastPublishAt = at;
      return Promise.resolve(structuredClone(publish));
    },
  };
}
