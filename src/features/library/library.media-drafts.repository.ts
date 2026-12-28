import type { UnitHandle } from '@/shared/data/unit-of-work';
import type { libraryMediaDraftsTable, MediaDraftStatus } from './library.schema';

export type { MediaDraftStatus };

/** A stored media draft (Git Issue #83): a picture or recording a token wrote, waiting for a person. */
export type MediaDraftRecord = typeof libraryMediaDraftsTable.$inferSelect;

/** What an insert takes: the store assigns `seq`; a new draft is `pending` and not reviewed. */
export type NewMediaDraft = Omit<MediaDraftRecord, 'seq' | 'status' | 'reviewedBy' | 'reviewedAt'>;

/** The person's decision on a pending draft, who made it and when. */
export interface MediaDraftReview {
  status: 'accepted' | 'discarded';
  by: string;
  at: Date;
}

/** The slot of a draft: one pending draft per asset, field and (for a grapheme's recording) sound. */
export const mediaDraftSlot = (assetId: string, field: string, soundId: string | null): string =>
  soundId === null ? `${assetId}:${field}` : `${assetId}:${field}:${soundId}`;

/** The newest first (insertion order). */
export const newestFirst = (a: MediaDraftRecord, b: MediaDraftRecord): number => b.seq - a.seq;

/**
 * Data-access port for `library_media_drafts`. Implementations: `library.media-drafts.repository.mock.ts` and
 * `library.media-drafts.repository.postgres.ts`; both pass `__tests__/library.media-drafts.repository.feature`.
 */
export interface MediaDraftsRepository {
  /** Stores a pending draft; the slot's earlier pending draft becomes `superseded` in the same unit and is returned. */
  insert: (draft: NewMediaDraft, unit: UnitHandle) => Promise<{ draft: MediaDraftRecord; superseded: MediaDraftRecord | undefined }>;
  find: (id: string) => Promise<MediaDraftRecord | undefined>;
  /** The newest accepted draft whose file has this key (Git Issue #39). */
  findAccepted: (objectKey: string) => Promise<MediaDraftRecord | undefined>;
  /** How many pending drafts each asset of a language has (assets with none are absent), in one read. */
  countPending: (languageCode: string) => Promise<Map<string, number>>;
  /** The pending drafts of these assets, newest first. */
  listPending: (assetIds: readonly string[]) => Promise<MediaDraftRecord[]>;
  /**
   * Marks a pending draft reviewed inside the caller's unit (`UnitOfWork.run`), so the decision commits or rolls back
   * with the rest of the unit; throws `BatchError { index: 0, reason: 'not-found' }` when the draft is not pending.
   */
  review: (id: string, review: MediaDraftReview, unit: UnitHandle) => Promise<MediaDraftRecord>;
  /** Deletes every draft of an asset, or only those of one of its sounds, and returns them. */
  deleteFor: (assetId: string, soundId?: string) => Promise<MediaDraftRecord[]>;
}
