import { type libraryReviewsTable, REVIEW_STATES, type ReviewCredential, type ReviewState } from './library.schema';

export { REVIEW_STATES };
export type { ReviewCredential, ReviewState };

/** A stored entry. */
export type ReviewRecord = typeof libraryReviewsTable.$inferSelect;

/** What an insert takes: the store assigns the order. */
export type NewReview = Omit<ReviewRecord, 'seq'>;

/** An entry that set a state. */
export type StateReview = ReviewRecord & { state: ReviewState };

export type AddReviewResult = { outcome: 'added'; review: ReviewRecord } | { outcome: 'no-language' } | { outcome: 'refused'; state: ReviewState };

/** The newest entry that set the state of one target (the asset itself, or a recording version), among an asset's `listFor` rows. */
export const newestState = (rows: readonly ReviewRecord[], audioVersionId: string | null): StateReview | undefined =>
  rows.find((row): row is StateReview => row.audioVersionId === audioVersionId && row.state !== null);

/**
 * Data-access port for `library_reviews`; rows are only added. Implementations: `library.reviews.repository.mock.ts` and
 * `library.reviews.repository.postgres.ts`; both pass `__tests__/library.reviews.repository.feature`.
 */
export interface ReviewsRepository {
  /**
   * Adds an entry, unless its target's state is one of `unlessState` (`refused`). Writes to one target run one after the
   * other, so the state read is the one the entry follows. The language row is locked too, so its delete leaves no entry
   * behind; `no-language` when it is gone.
   */
  add: (review: NewReview, unlessState?: readonly ReviewState[]) => Promise<AddReviewResult>;
  /** An asset's entries and its recordings', newest first, a deleted asset's too. */
  listFor: (assetId: string) => Promise<ReviewRecord[]>;
  /** By asset id, the entry that set each asset's own state in a language (one read, for lists); assets without one are absent. */
  currentByLanguage: (languageCode: string) => Promise<Map<string, StateReview>>;
}
