import type { JobKind, JobState } from './publishing.types';

export interface PublishingJobRecord {
  id: string;
  kind: JobKind;
  state: JobState;
  requestedBy: string;
  requestedAt: Date;
  finishedAt: Date | null;
  error: string | null;
}

/**
 * Port to the static publisher. The mock completes jobs instantly; the real implementation
 * queues the CMS-bucket rebuild / PUBLIC-bucket sync and reports progress.
 */
export interface PublishingRepository {
  lastPublishAt: () => Promise<Date | null>;
  /** Most recent job of each kind. */
  latestJob: (kind: JobKind) => Promise<PublishingJobRecord | undefined>;
  findJob: (id: string) => Promise<PublishingJobRecord | undefined>;
  startJob: (job: Pick<PublishingJobRecord, 'id' | 'kind' | 'requestedBy' | 'requestedAt'>) => Promise<PublishingJobRecord>;
}
