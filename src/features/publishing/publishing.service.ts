import { randomUUID } from 'node:crypto';
import type { ContentItemRecord, ContentItemsRepository } from '@/features/content-items';
import type { LanguagesRepository } from '@/features/languages';
import type { ManifestsRepository } from '@/features/manifests';
import { ConflictError, NotFoundError } from '@/shared/http/errors';
import type { PublishingJobRecord, PublishingRepository } from './publishing.repository';
import type { ChangeReport, PublishingJob, PublishingStatus } from './publishing.types';
import type { StartJobInput } from './publishing.validation';

export interface PublishingService {
  status: () => Promise<PublishingStatus>;
  changes: () => Promise<ChangeReport>;
  startJob: (input: StartJobInput, by: string) => Promise<PublishingJob>;
  getJob: (id: string) => Promise<PublishingJob>;
}

export interface PublishingServiceDeps {
  repository: PublishingRepository;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  manifests: Pick<ManifestsRepository, 'findAll'>;
  languages: Pick<LanguagesRepository, 'findAll'>;
  now?: () => Date;
  generateId?: () => string;
}

const DAY_MS = 86_400_000;

const toJob = (row: PublishingJobRecord): PublishingJob => ({
  id: row.id,
  kind: row.kind,
  state: row.state,
  requestedBy: row.requestedBy,
  requestedAt: row.requestedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
  error: row.error,
});

const label = (i: ContentItemRecord): string =>
  `${i.kind} ${i.engineSlug}${i.bookSlug ? `/${i.bookSlug}` : ''}${i.langCode ? `/${i.langCode}` : ''} v${String(i.version)}`;

const isAfter = (date: Date | null, since: Date): date is Date => date !== null && date > since;

export function createPublishingService({
  repository,
  contentItems,
  manifests,
  languages,
  now = () => new Date(),
  generateId = randomUUID,
}: PublishingServiceDeps): PublishingService {
  return {
    status: async () => {
      const [lastPublishAt, rebuild, publish] = await Promise.all([
        repository.lastPublishAt(),
        repository.latestJob('rebuild'),
        repository.latestJob('publish'),
      ]);
      return {
        lastPublishAt: lastPublishAt?.toISOString() ?? null,
        daysSincePublish: lastPublishAt ? Math.floor((now().getTime() - lastPublishAt.getTime()) / DAY_MS) : null,
        rebuild: rebuild ? toJob(rebuild) : null,
        publish: publish ? toJob(publish) : null,
      };
    },

    changes: async () => {
      const since = await repository.lastPublishAt();
      if (!since) return { since: null, changes: null };
      const [items, manifestRows, languageRows] = await Promise.all([
        contentItems.findAll(),
        manifests.findAll(),
        languages.findAll(),
      ]);
      return {
        since: since.toISOString(),
        changes: {
          uploaded: items
            .filter((i) => i.createdAt > since)
            .map((i) => ({ label: label(i), by: i.uploadedBy, at: i.createdAt.toISOString(), status: i.status })),
          // lastPromotedAt is never cleared, so promote-then-demote reports both events.
          promoted: items.flatMap((i) =>
            isAfter(i.lastPromotedAt, since)
              ? [{ label: label(i), by: i.lastPromotedBy, at: i.lastPromotedAt.toISOString(), currentStatus: i.status }]
              : [],
          ),
          demoted: items.flatMap((i) =>
            isAfter(i.demotedAt, since) && i.status === 'development'
              ? [{ label: label(i), by: i.demotedBy, at: i.demotedAt.toISOString() }]
              : [],
          ),
          manifests: manifestRows
            .filter((m) => m.updatedAt > since)
            .map((m) => ({
              id: m.id,
              name: m.name,
              type: m.type,
              langCode: m.langCode,
              updatedAt: m.updatedAt.toISOString(),
              updatedBy: m.updatedBy,
            })),
          languages: languageRows
            .filter((l) => l.createdAt > since)
            .map((l) => ({ code: l.code, displayName: l.displayName, createdAt: l.createdAt.toISOString() })),
        },
      };
    },

    startJob: async ({ kind }, by) => {
      const latest = await repository.latestJob(kind);
      if (latest && (latest.state === 'queued' || latest.state === 'running')) {
        throw new ConflictError(`A ${kind} job is already ${latest.state}`);
      }
      return toJob(await repository.startJob({ id: generateId(), kind, requestedBy: by, requestedAt: now() }));
    },

    getJob: async (id) => {
      const row = await repository.findJob(id);
      if (!row) throw new NotFoundError(`Publishing job ${id} not found`);
      return toJob(row);
    },
  };
}
