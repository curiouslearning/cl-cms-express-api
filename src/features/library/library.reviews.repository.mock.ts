import { asMockUnit } from '@/shared/data/unit-of-work';
import type { ReviewRecord, ReviewsRepository, ReviewState, StateReview } from './library.reviews.repository';

export interface MockReviewsOptions {
  languageExists?: (code: string) => Promise<boolean>;
  /** Whether an asset is in the registry and not retired. */
  assetLive?: (id: string) => Promise<boolean>;
  /** The keyed lock the language delete holds (shared by the mock repositories). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

const stateOf = ({ assetId, audioVersionId, contentFingerprint, createdAt }: ReviewRecord, state: ReviewState): StateReview => ({ assetId, audioVersionId, state, contentFingerprint, createdAt });

/** In-memory reviews (Git Issue #40). */
export function createMockReviewsRepository({ languageExists = () => Promise.resolve(true), assetLive = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockReviewsOptions = {}): ReviewsRepository & {
  /** Called by the language delete, which holds the lock. */
  deleteByLanguage: (languageCode: string) => Promise<void>;
} {
  let rows: ReviewRecord[] = [];
  let seq = 0;
  /** Each target's newest entry with a state, by the recording's id or null, among an asset's rows. */
  const currentOf = (assetId: string): StateReview[] => {
    const current = new Map<string | null, StateReview>();
    for (const row of rows) if (row.assetId === assetId && row.state !== null) current.set(row.audioVersionId, stateOf(row, row.state));
    return [...current.values()];
  };

  return {
    add: (review, unlessState = [], unit) =>
      lockLanguage(review.languageCode, async () => {
        if (!(await languageExists(review.languageCode))) return { outcome: 'no-language' };
        if (!(await assetLive(review.assetId))) return { outcome: 'no-asset' };
        const state = currentOf(review.assetId).find((row) => row.audioVersionId === review.audioVersionId)?.state;
        if (state && unlessState.includes(state)) return { outcome: 'refused', state };
        const row: ReviewRecord = { ...review, createdAt: review.createdAt(), seq: ++seq };
        rows.push(row);
        if (unit) {
          asMockUnit(unit).undo.push(() => {
            rows = rows.filter((other) => other !== row);
          });
        }
        return { outcome: 'added', review: { ...row } };
      }),
    listFor: (assetId, { limit, offset }) => {
      const all = rows.filter((row) => row.assetId === assetId).reverse();
      return Promise.resolve({ items: all.slice(offset, offset + limit).map((row) => ({ ...row })), total: all.length });
    },
    currentOf: (assetId) => Promise.resolve(currentOf(assetId)),
    currentByLanguage: (languageCode) => {
      const current = new Map<string, StateReview>();
      for (const row of rows) if (row.languageCode === languageCode && row.audioVersionId === null && row.state !== null) current.set(row.assetId, stateOf(row, row.state));
      return Promise.resolve(current);
    },
    currentRecordingsByLanguage: (languageCode) => {
      const current = new Map<string, StateReview>();
      for (const row of rows) if (row.languageCode === languageCode && row.audioVersionId !== null && row.state !== null) current.set(row.audioVersionId, stateOf(row, row.state));
      return Promise.resolve(current);
    },
    deleteByLanguage: (languageCode) => {
      rows = rows.filter((row) => row.languageCode !== languageCode);
      return Promise.resolve();
    },
  };
}
