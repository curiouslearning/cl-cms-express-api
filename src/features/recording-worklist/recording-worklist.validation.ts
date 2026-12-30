import { z } from 'zod';
import { RECORDED_TYPES } from '@/features/library';

/** `limit` 1-200 (default 50), `offset` >= 0, as the library's list. */
export const worklistQuerySchema = z.object({
  type: z.enum(RECORDED_TYPES).optional(),
  /** `any`, or the app id of a game switched on in the language (another one is a 400, checked by the service). */
  neededBy: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type WorklistQuery = z.infer<typeof worklistQuerySchema>;
