import type {
  DeliveryRecord,
  PublishRequest,
  PublishStateRecord,
  RebuildRequest,
  RebuildStateRecord,
} from './publishing.repository';

/**
 * The instant publisher's rules, shared by the mock and the Postgres repository so both behave the same. Each
 * function changes `data` in place and returns the new state of the job it touched.
 *
 * A rebuild moves the CMS bucket to the requested revision at once; a publish catches the PUBLIC bucket up to it.
 * While a seeded job is running, new requests are coalesced into it (scheduled / intended revision) instead of
 * refused.
 */
export function applyRebuild(data: DeliveryRecord, { mode, reason, at }: RebuildRequest): RebuildStateRecord {
  const rebuild = data.rebuild;
  rebuild.requestId += 1;
  if (rebuild.running) {
    rebuild.scheduled = true;
    rebuild.pendingReasons.push(reason);
    return rebuild;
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
  return rebuild;
}

export function applyPublish(data: DeliveryRecord, { at }: PublishRequest): PublishStateRecord {
  const publish = data.publish;
  publish.intendedRevision = data.rebuild.completionId;
  if (publish.running) return publish;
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
  return publish;
}
