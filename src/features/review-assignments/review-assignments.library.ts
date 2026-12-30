import type { LibraryAssetDetailPart, LibraryRepository, LibraryServices, SourceItem } from '@/features/library';
import { NotFoundError } from '@/shared/http/errors';
import type { AssignmentLibrary } from './review-assignments.service';

export interface AssignmentLibraryDeps {
  services: Pick<LibraryServices, 'read' | 'audioVersions' | 'reviews'>;
  /** The registry's rows of a language, the deleted assets' too. */
  listAssets: LibraryRepository['listAssets'];
  /** The letters of a language with their sounds. */
  letters: (language: string) => Promise<readonly SourceItem[]>;
}

const soundsOf = (detail: LibraryAssetDetailPart) => (detail.type === 'grapheme' ? detail.sounds : []);

/** What the assignments ask of the library, on the services its own routes call. */
export function createAssignmentLibrary({ services: { read, audioVersions, reviews }, listAssets, letters }: AssignmentLibraryDeps): AssignmentLibrary {
  return {
    reviews,
    select: async (language, { type, review, from, to }) => {
      const { items } = await read.list({ language, type, ...(review === undefined ? {} : { review }), sort: 'text', limit: to - from + 1, offset: from - 1 });
      const recorded = new Map(
        (type === 'grapheme' ? await letters(language) : []).map(({ asset, detail }) => [asset.id, soundsOf(detail).filter(({ hasAudio }) => hasAudio).map(({ id }) => id)]),
      );
      return items.map(({ id, audioState }) => ({ id, type, recordings: type === 'grapheme' ? (recorded.get(id) ?? []) : audioState === 'linked' ? [null] : [] }));
    },
    stands: async (assetId, audioVersionId, state) => {
      const review = audioVersionId === null ? (await read.detail(assetId)).review : (await audioVersions.list(assetId, false)).find(({ id }) => id === audioVersionId)?.review;
      return review?.state === state && !review.changedSince;
    },
    texts: async (language) => new Map((await listAssets(language)).map(({ id, text, retiredAt }) => [id, { text, deleted: retiredAt !== null }])),
    item: async (assetId) => {
      try {
        const { text, gloss, contentMarker, review, detail } = await read.detail(assetId);
        if (contentMarker === null) return undefined;
        const labels = new Map(soundsOf(detail).map(({ id, phoneme }) => [id, phoneme.label]));
        const recordings = (await audioVersions.list(assetId, false)).filter(({ current }) => current);
        return {
          text,
          gloss,
          imageUrl: detail.type === 'grapheme' && detail.hasImage ? `/api/graphemes/${assetId}/image` : null,
          contentMarker,
          changedSince: review?.changedSince ?? false,
          recordings: recordings.map(({ id, soundId, fileUrl, review: { changedSince } }) => ({
            soundId,
            label: soundId === null ? null : (labels.get(soundId) ?? null),
            audioVersionId: id,
            fileUrl,
            changedSince,
          })),
        };
      } catch (error: unknown) {
        if (error instanceof NotFoundError) return undefined;
        throw error;
      }
    },
  };
}
