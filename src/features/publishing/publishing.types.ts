/** Where a bucket's artifacts live (`mock` until real buckets exist). */
export interface BucketInfo {
  backend: string;
  artifacts: number;
}

export interface RebuildSummary {
  ok: boolean;
  written: number;
  skipped: number;
  deleted: number;
  total: number;
  ms: number;
  errors: string[];
}

export interface PublishSummary {
  ok: boolean;
  copied: number;
  upToDate: number;
  deleted: number;
  total: number;
  ms: number;
  error: string | null;
  cdnInvalidated: number | null;
  cdnError: string | null;
}

export const REBUILD_MODES = ['full', 'targeted'] as const;
export type RebuildMode = (typeof REBUILD_MODES)[number];
export type RebuildStateName = 'idle' | 'current' | 'queued' | 'running' | 'failed';
/** `pending` = the CMS bucket is ahead of the PUBLIC bucket (unpublished changes). */
export type PublishStateName = 'idle' | 'pending' | 'running' | 'succeeded' | 'failed';

/** Rebuild of the CMS bucket's static artifacts. */
export interface RebuildState {
  state: RebuildStateName;
  running: boolean;
  /** Another rebuild is queued behind the running one. */
  scheduled: boolean;
  mode: RebuildMode | null;
  phase: string | null;
  currentItem: string | null;
  pendingReasons: string[];
  /** Latest requested revision. */
  requestId: number;
  /** Revision the CMS bucket represents. */
  completionId: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  lastResult: RebuildSummary | null;
}

/** Sync of the CMS bucket to the PUBLIC bucket. */
export interface PublishState {
  state: PublishStateName;
  running: boolean;
  intendedRevision: number;
  /** Revision the PUBLIC bucket represents. */
  representedRevision: number;
  runningRevision: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  failedAt: string | null;
  error: string | null;
  lastResult: PublishSummary | null;
}

/** Matches the SPA's `DeliveryStatus` field for field. */
export interface DeliveryStatus {
  cms: BucketInfo;
  public: BucketInfo;
  baseUrl: string;
  publicBaseUrl: string;
  cdnEnabled: boolean;
  lastPublishAt: string | null;
  daysSincePublish: number | null;
  rebuild: RebuildState;
  publish: PublishState;
}

export interface ChangeReport {
  since: string | null;
  /** Null when nothing has been published yet. */
  changes: {
    uploaded: { label: string; by: string | null; at: string; status: string }[];
    promoted: { label: string; by: string | null; at: string; currentStatus: string }[];
    demoted: { label: string; by: string | null; at: string }[];
    manifests: {
      id: string;
      name: string;
      type: string;
      langCode: string | null;
      updatedAt: string;
      updatedBy: string | null;
    }[];
    languages: { code: string; displayName: string; createdAt: string }[];
  } | null;
}
