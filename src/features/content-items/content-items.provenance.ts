import type { AssetProvenance } from '@/features/library';
import type { ShippedVersion } from '@/features/revisions';
import { NotFoundError } from '@/shared/http/errors';
import type { ContentItemsRepository } from './content-items.repository';
import type { ContentItemProvenance, UsedAsset } from './content-items.types';

export interface ProvenanceDeps {
  repository: Pick<ContentItemsRepository, 'findById'>;
  /** The Publish that shipped a version last, or that revision when it did; supplied by the revisions feature. */
  shippedIn: (itemId: string, revision?: number) => Promise<ShippedVersion | undefined>;
  /** Each asset's audio fingerprint in a library snapshot, by key; supplied by the library feature. */
  audioFingerprints: (snapshotId: string) => Promise<ReadonlyMap<string, string | null>>;
  /** The user id of an email, removed users included. */
  userIdOf: (email: string) => Promise<string | undefined>;
}

export interface ProvenanceQuery {
  revision?: number | undefined;
  langCode?: string | undefined;
}

export interface ContentItemProvenanceService {
  /** Where a version came from and what its Publish was made from (Git Issue #58, R-66); 404 for an unknown version. */
  get: (id: string, query?: ProvenanceQuery) => Promise<ContentItemProvenance>;
}

type ReviewStates = Record<AssetProvenance['review']['state'], number>;

const statesOf = (assets: readonly AssetProvenance[]): ReviewStates => {
  const counts: ReviewStates = { notReviewed: 0, aiChecked: 0, nativeReviewed: 0, problemFound: 0 };
  for (const { review } of assets) counts[review.state] += 1;
  return counts;
};

export function createContentItemProvenance({ repository, shippedIn, audioFingerprints, userIdOf }: ProvenanceDeps): ContentItemProvenanceService {
  const withAudio = async (snapshotId: string | null, assets: readonly AssetProvenance[]): Promise<UsedAsset[]> => {
    const fingerprints = snapshotId === null ? new Map<string, string | null>() : await audioFingerprints(snapshotId);
    return assets.map(({ key, review, recordings }) => ({ key, audioFingerprint: fingerprints.get(key) ?? null, review, recordings }));
  };

  return {
    get: async (id, { revision, langCode } = {}) => {
      const row = await repository.findById(id);
      if (!row) throw new NotFoundError(`Content item ${id} not found`);
      const shipped = await shippedIn(id, revision);
      if (revision !== undefined && shipped === undefined) throw new NotFoundError(`Revision ${String(revision)} did not publish content item ${id}`);
      const languages = (shipped?.languages ?? []).filter((language) => langCode === undefined || language.langCode === langCode);
      // A version of an engine ships in many languages, each with up to thousands of assets: one language's are listed.
      const listed = languages.length === 1;
      return {
        itemId: id,
        origin: {
          kind: 'upload',
          snapshotId: null,
          uploadedAt: row.createdAt.toISOString(),
          uploadedBy: row.uploadedBy === null ? null : { userId: (await userIdOf(row.uploadedBy)) ?? null, role: row.uploadedRole },
          sha256: row.sha256,
        },
        published:
          shipped === undefined
            ? null
            : {
                revision: shipped.revision,
                publishedAt: shipped.publishedAt,
                rollbackOf: shipped.rollbackOf,
                live: shipped.live,
                languages: await Promise.all(
                  languages.map(async ({ langCode: code, apps, record }) => ({
                    langCode: code,
                    apps,
                    record: record && {
                      snapshotId: record.snapshotId,
                      assetsTotal: record.assets.length,
                      reviewStates: statesOf(record.assets),
                      assets: listed ? await withAudio(record.snapshotId, record.assets) : null,
                    },
                  })),
                ),
              },
      };
    },
  };
}
