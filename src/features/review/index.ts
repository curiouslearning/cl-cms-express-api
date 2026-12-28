// What an outside reviewer sees (Git Issue #61, F18): the letters, words, syllables and sentences, or the games, of the
// languages an admin gave them. Reads only: no table, no write route. The one mount opened to the reviewer roles.
import type { Router } from 'express';
import { createReviewRouter } from './review.routes';
import { createReviewService, type ReviewDeps } from './review.service';

/** Composition root: the read-only router, mounted at /api/review. */
export function reviewModule({ publicApiBase, ...deps }: ReviewDeps & { publicApiBase?: string | undefined }): Router {
  return createReviewRouter(createReviewService(deps), publicApiBase);
}

export type { ReviewDeps, ReviewService } from './review.service';
export type { ReviewAsset, ReviewAssetPage, ReviewAssetType, ReviewGame, ReviewLanguage } from './review.types';
