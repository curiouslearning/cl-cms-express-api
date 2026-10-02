import type { ContentItemRecord, ContentItemsRepository } from '@/features/content-items';
import type { LanguagesRepository } from '@/features/languages';
import type { ManifestsRepository } from '@/features/manifests';
import type { PublishingRepository, PublishStateRecord, RebuildStateRecord } from './publishing.repository';
import type { ChangeReport, DeliveryStatus, PublishState, RebuildState } from './publishing.types';
import type { RebuildRequestInput } from './publishing.validation';

export interface PublishingService {
  status: () => Promise<DeliveryStatus>;
  changes: () => Promise<ChangeReport>;
  requestRebuild: (input: RebuildRequestInput, by: string) => Promise<RebuildState>;
  requestPublish: (by: string) => Promise<PublishState>;
  /** Used by other features after an editorial change: a targeted, non-fresh rebuild. */
  scheduleRebuild: (reason: string) => Promise<void>;
  /** Base URL of the PUBLIC bucket (for manifest public URLs). */
  publicBaseUrl: () => Promise<string>;
}

export interface PublishingServiceDeps {
  repository: PublishingRepository;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  manifests: Pick<ManifestsRepository, 'findAll'>;
  languages: Pick<LanguagesRepository, 'findAll'>;
  now?: () => Date;
}

const DAY_MS = 86_400_000;
/** Who requests the rebuilds that editorial changes schedule. */
const SYSTEM = 'system';

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

const toRebuild = (row: RebuildStateRecord): RebuildState => ({
  ...row,
  startedAt: iso(row.startedAt),
  finishedAt: iso(row.finishedAt),
});

/** `pending` = the CMS bucket is ahead of what the PUBLIC bucket represents. */
const toPublish = (row: PublishStateRecord, cmsRevision: number): PublishState => ({
  ...row,
  state: !row.running && row.state !== 'failed' && cmsRevision > row.representedRevision ? 'pending' : row.state,
  startedAt: iso(row.startedAt),
  finishedAt: iso(row.finishedAt),
  failedAt: iso(row.failedAt),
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
}: PublishingServiceDeps): PublishingService {
  const requestRebuild = async ({ mode, fresh }: RebuildRequestInput, by: string, reason: string) =>
    toRebuild(await repository.requestRebuild({ mode, fresh, reason, requestedBy: by, at: now() }));

  return {
    status: async () => {
      const d = await repository.delivery();
      return {
        cms: d.cms,
        public: d.public,
        baseUrl: d.baseUrl,
        publicBaseUrl: d.publicBaseUrl,
        cdnEnabled: d.cdnEnabled,
        lastPublishAt: iso(d.lastPublishAt),
        daysSincePublish: d.lastPublishAt
          ? Math.max(0, Math.floor((now().getTime() - d.lastPublishAt.getTime()) / DAY_MS))
          : null,
        rebuild: toRebuild(d.rebuild),
        publish: toPublish(d.publish, d.rebuild.completionId),
      };
    },

    changes: async () => {
      const since = (await repository.delivery()).lastPublishAt;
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
              langCode: m.langCode || null,
              updatedAt: m.updatedAt.toISOString(),
              updatedBy: m.updatedBy,
            })),
          languages: languageRows
            .filter((l) => l.createdAt > since)
            .map((l) => ({ code: l.code, displayName: l.displayName, createdAt: l.createdAt.toISOString() })),
        },
      };
    },

    requestRebuild: (input, by) => requestRebuild(input, by, 'manual rebuild'),

    requestPublish: async (by) => {
      const row = await repository.requestPublish({ requestedBy: by, at: now() });
      const { rebuild } = await repository.delivery();
      return toPublish(row, rebuild.completionId);
    },

    scheduleRebuild: async (reason) => {
      await requestRebuild({ mode: 'targeted', fresh: false }, SYSTEM, reason);
    },

    publicBaseUrl: async () => (await repository.delivery()).publicBaseUrl,
  };
}
