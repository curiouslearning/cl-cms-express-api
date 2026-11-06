import { z } from 'zod';
import { ASSET_TYPES } from '@/shared/data/asset-registry';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

const language = z.string().trim().min(1, 'Language is required').max(64);

export const summaryQuerySchema = z.object({ language });

/** `limit` 1-200 (default 50), `offset` >= 0; other query parameters are ignored. */
export const listQuerySchema = z.object({
  language,
  type: z.enum(ASSET_TYPES),
  q: z.string().trim().max(100).optional(),
  tag: z.string().trim().max(40).optional(),
  audio: z.enum(['missing', 'linked']).optional(),
  sort: z.enum(['text', 'updatedAt']).default('text'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListQuery = z.infer<typeof listQuerySchema>;
