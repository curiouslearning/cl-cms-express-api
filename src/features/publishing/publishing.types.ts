export const JOB_KINDS = ['rebuild', 'publish'] as const;
/** `rebuild` refreshes the CMS bucket's static artifacts; `publish` syncs them to the PUBLIC bucket. */
export type JobKind = (typeof JOB_KINDS)[number];
export type JobState = 'queued' | 'running' | 'succeeded' | 'failed';

export interface PublishingJob {
  id: string;
  kind: JobKind;
  state: JobState;
  requestedBy: string;
  requestedAt: string;
  finishedAt: string | null;
  error: string | null;
}

export interface PublishingStatus {
  lastPublishAt: string | null;
  daysSincePublish: number | null;
  rebuild: PublishingJob | null;
  publish: PublishingJob | null;
}

export interface ChangeReport {
  since: string | null;
  /** Null when nothing has been published yet. */
  changes: {
    uploaded: { label: string; by: string | null; at: string; status: string }[];
    promoted: { label: string; by: string | null; at: string; currentStatus: string }[];
    demoted: { label: string; by: string | null; at: string }[];
    manifests: { id: string; name: string; type: string; langCode: string; updatedAt: string; updatedBy: string | null }[];
    languages: { code: string; displayName: string; createdAt: string }[];
  } | null;
}
