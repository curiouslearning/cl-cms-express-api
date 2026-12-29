import { z } from 'zod';
import { REVIEW_ASSET_TYPES } from './review.types';

const language = z.string().trim().toLowerCase().min(1, 'Language code is required').max(64);

export const gamesQuerySchema = z.object({ language });

/** `limit` 1-200 (default 50), `offset` >= 0, as `GET /api/library`. */
export const assetsQuerySchema = z.object({
  language,
  type: z.enum(REVIEW_ASSET_TYPES),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type AssetsQuery = z.infer<typeof assetsQuerySchema>;
