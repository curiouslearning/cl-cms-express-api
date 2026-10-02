import type { BucketInfo, PublishSummary, RebuildMode, RebuildStateName, RebuildSummary } from './publishing.types';

export interface RebuildStateRecord {
  state: RebuildStateName;
  running: boolean;
  scheduled: boolean;
  mode: RebuildMode | null;
  phase: string | null;
  currentItem: string | null;
  pendingReasons: string[];
  requestId: number;
  completionId: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  lastResult: RebuildSummary | null;
}

/** `pending` is derived by the service (CMS revision ahead of the published one), never stored. */
export interface PublishStateRecord {
  state: 'idle' | 'running' | 'succeeded' | 'failed';
  running: boolean;
  intendedRevision: number;
  representedRevision: number;
  runningRevision: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  failedAt: Date | null;
  error: string | null;
  lastResult: PublishSummary | null;
}

export interface DeliveryRecord {
  cms: BucketInfo;
  public: BucketInfo;
  baseUrl: string;
  publicBaseUrl: string;
  cdnEnabled: boolean;
  lastPublishAt: Date | null;
  rebuild: RebuildStateRecord;
  publish: PublishStateRecord;
}

export interface RebuildRequest {
  mode: RebuildMode;
  fresh: boolean;
  reason: string;
  requestedBy: string;
  at: Date;
}

export interface PublishRequest {
  requestedBy: string;
  at: Date;
}

/**
 * Port to the static publisher: rebuilds the CMS bucket and publishes it to the PUBLIC bucket.
 * Requests made while work of the same kind is queued or running are coalesced, never refused.
 * The mock completes instantly; the real one (B-LATER-4) queues durably and reports progress.
 */
export interface PublishingRepository {
  delivery: () => Promise<DeliveryRecord>;
  requestRebuild: (request: RebuildRequest) => Promise<RebuildStateRecord>;
  requestPublish: (request: PublishRequest) => Promise<PublishStateRecord>;
}
