import type { UnitHandle } from '@/shared/data/unit-of-work';
import { type libraryReviewsTable, REVIEW_STATES, type ReviewCredential, type ReviewState } from './library.schema';

export { REVIEW_STATES };
export type { ReviewCredential, ReviewState };

/** A stored entry. */
export type ReviewRecord = typeof libraryReviewsTable.$inferSelect;

/** What an insert takes: the store assigns the order, and reads the time when the entry's turn comes, so times follow the order. */
export type NewReview = Omit<ReviewRecord, 'seq' | 'createdAt'> & { createdAt: () => Date };

/** The entry that set a state, with what a current state needs of it: no comment or author. */
export type StateReview = Pick<ReviewRecord, 'assetId' | 'audioVersionId' | 'contentFingerprint' | 'createdAt'> & { state: ReviewState };

export type AddReviewResult = { outcome: 'added'; review: ReviewRecord } | { outcome: 'no-language' } | { outcome: 'no-asset' } | { outcome: 'refused'; state: ReviewState };

export interface ReviewPage {
  limit: number;
  offset: number;
}

/**
 * Data-access port for `library_reviews`; rows are only added. Implementations: `library.reviews.repository.mock.ts` and
 * `library.reviews.repository.postgres.ts`; both pass `__tests__/library.reviews.repository.feature`.
 */
export interface ReviewsRepository {
  /**
   * Adds an entry, unless its target's state is one of `unlessState` (`refused`). Writes to one target run one after the
   * other, so the state read is the one the entry follows. The language row is locked too, so its delete leaves no entry
   * behind; `no-language` when it is gone. The asset is read under a lock too:
   * `no-asset` when it was deleted, or never existed. In a `unit` the entry is stored or undone with it, and nothing but
   * the unit's transaction is used (Git Issue #62).
   */
  add: (review: NewReview, unlessState?: readonly ReviewState[], unit?: UnitHandle) => Promise<AddReviewResult>;
  /** A page of an asset's entries and its recordings', newest first, and how many there are; a deleted asset's too. */
  listFor: (assetId: string, page: ReviewPage) => Promise<{ items: ReviewRecord[]; total: number }>;
  /** The entry that set the state of the asset itself and of each of its recordings, in no order; none for one never set. */
  currentOf: (assetId: string) => Promise<StateReview[]>;
  /** By asset id, the entry that set each asset's own state in a language (one read, for lists); assets without one are absent. */
  currentByLanguage: (languageCode: string) => Promise<Map<string, StateReview>>;
  /** By audio version id, the entry that set each recording's state in a language (one read; Git Issue #58). */
  currentRecordingsByLanguage: (languageCode: string) => Promise<Map<string, StateReview>>;
}
