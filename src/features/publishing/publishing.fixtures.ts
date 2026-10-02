import type { DeliveryRecord } from './publishing.repository';

const MOCK_ARTIFACTS = 42;
const lastPublishAt = new Date('2026-09-20T17:00:00.000Z');

/** Delivery state of the mock buckets: revision 3, fully published on 2026-09-20. */
export const publishingFixtures = (): DeliveryRecord => ({
  cms: { backend: 'mock', artifacts: MOCK_ARTIFACTS },
  public: { backend: 'mock', artifacts: MOCK_ARTIFACTS },
  // `.invalid` hosts can never resolve, so nobody mistakes these for real buckets.
  baseUrl: 'https://cms-bucket.mock.invalid',
  publicBaseUrl: 'https://public-bucket.mock.invalid',
  cdnEnabled: false,
  lastPublishAt,
  rebuild: {
    state: 'current',
    running: false,
    scheduled: false,
    mode: 'full',
    phase: null,
    currentItem: null,
    pendingReasons: [],
    requestId: 3,
    completionId: 3,
    startedAt: new Date('2026-09-20T16:55:00.000Z'),
    finishedAt: new Date('2026-09-20T16:58:00.000Z'),
    error: null,
    lastResult: { ok: true, written: 2, skipped: MOCK_ARTIFACTS - 2, deleted: 0, total: MOCK_ARTIFACTS, ms: 0, errors: [] },
  },
  publish: {
    state: 'succeeded',
    running: false,
    intendedRevision: 3,
    representedRevision: 3,
    runningRevision: null,
    startedAt: new Date('2026-09-20T16:58:00.000Z'),
    finishedAt: lastPublishAt,
    failedAt: null,
    error: null,
    lastResult: {
      ok: true,
      copied: 2,
      upToDate: MOCK_ARTIFACTS - 2,
      deleted: 0,
      total: MOCK_ARTIFACTS,
      ms: 0,
      error: null,
      cdnInvalidated: null,
      cdnError: null,
    },
  },
});

/** A publisher that has never rebuilt or published anything. */
export const neverPublishedFixtures = (): DeliveryRecord => ({
  ...publishingFixtures(),
  cms: { backend: 'mock', artifacts: 0 },
  public: { backend: 'mock', artifacts: 0 },
  lastPublishAt: null,
  rebuild: {
    state: 'idle',
    running: false,
    scheduled: false,
    mode: null,
    phase: null,
    currentItem: null,
    pendingReasons: [],
    requestId: 0,
    completionId: 0,
    startedAt: null,
    finishedAt: null,
    error: null,
    lastResult: null,
  },
  publish: {
    state: 'idle',
    running: false,
    intendedRevision: 0,
    representedRevision: 0,
    runningRevision: null,
    startedAt: null,
    finishedAt: null,
    failedAt: null,
    error: null,
    lastResult: null,
  },
});
