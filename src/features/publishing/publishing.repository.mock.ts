import type { PublishingJobRecord, PublishingRepository } from './publishing.repository';

export interface PublishingSeed {
  lastPublishAt: Date | null;
  jobs: PublishingJobRecord[];
}

export const publishingFixtures = (): PublishingSeed => ({
  lastPublishAt: new Date('2026-09-20T17:00:00.000Z'),
  jobs: [
    {
      id: 'd0000000-0000-4000-8000-000000000001',
      kind: 'publish',
      state: 'succeeded',
      requestedBy: 'admin@curiouslearning.org',
      requestedAt: new Date('2026-09-20T16:55:00.000Z'),
      finishedAt: new Date('2026-09-20T17:00:00.000Z'),
      error: null,
    },
  ],
});

/** In-memory publisher: every job succeeds immediately; a publish moves `lastPublishAt`. */
export function createMockPublishingRepository(seed: PublishingSeed = publishingFixtures()): PublishingRepository {
  const data = structuredClone(seed);

  return {
    lastPublishAt: () => Promise.resolve(data.lastPublishAt),

    latestJob: (kind) =>
      Promise.resolve(
        structuredClone(
          data.jobs
            .filter((job) => job.kind === kind)
            .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime())[0],
        ),
      ),

    findJob: (id) => Promise.resolve(structuredClone(data.jobs.find((job) => job.id === id))),

    startJob: (job) => {
      const record: PublishingJobRecord = {
        ...job,
        state: 'succeeded',
        finishedAt: job.requestedAt,
        error: null,
      };
      data.jobs.push(record);
      if (job.kind === 'publish') data.lastPublishAt = job.requestedAt;
      return Promise.resolve(structuredClone(record));
    },
  };
}
