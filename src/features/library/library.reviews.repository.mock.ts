import { newestState, type ReviewRecord, type ReviewsRepository, type StateReview } from './library.reviews.repository';

export interface MockReviewsOptions {
  languageExists?: (code: string) => Promise<boolean>;
  /** The keyed lock the language delete holds (shared by the mock repositories). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

/** In-memory reviews (Git Issue #40). */
export function createMockReviewsRepository({ languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockReviewsOptions = {}): ReviewsRepository & {
  /** Called by the language delete, which holds the lock. */
  deleteByLanguage: (languageCode: string) => Promise<void>;
} {
  let rows: ReviewRecord[] = [];
  let seq = 0;
  const newestFirst = (of: (row: ReviewRecord) => boolean): ReviewRecord[] => rows.filter(of).reverse().map((row) => ({ ...row }));

  return {
    add: (review, unlessState = []) =>
      lockLanguage(review.languageCode, async () => {
        if (!(await languageExists(review.languageCode))) return { outcome: 'no-language' };
        const state = newestState(newestFirst((row) => row.assetId === review.assetId), review.audioVersionId)?.state;
        if (state && unlessState.includes(state)) return { outcome: 'refused', state };
        const row: ReviewRecord = { ...review, seq: ++seq };
        rows.push(row);
        return { outcome: 'added', review: { ...row } };
      }),
    listFor: (assetId) => Promise.resolve(newestFirst((row) => row.assetId === assetId)),
    currentByLanguage: (languageCode) => {
      const current = new Map<string, StateReview>();
      for (const row of rows) if (row.languageCode === languageCode && row.audioVersionId === null && row.state !== null) current.set(row.assetId, { ...row, state: row.state });
      return Promise.resolve(current);
    },
    deleteByLanguage: (languageCode) => {
      rows = rows.filter((row) => row.languageCode !== languageCode);
      return Promise.resolve();
    },
  };
}
