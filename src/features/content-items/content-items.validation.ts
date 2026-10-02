import { z } from 'zod';
import { CHANNELS, CONTENT_KINDS } from './content-items.types';

const queryBoolean = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => value === 'true' || value === '1');

export const contentItemIdParamsSchema = z.object({ id: z.uuid() });

export const contentItemFilterSchema = z
  .object({
    kind: z.enum(CONTENT_KINDS),
    status: z.enum(CHANNELS),
    engineSlug: z.string().trim().min(1),
    langCode: z.string().trim().min(1),
  })
  .partial();

export const updateContentItemSchema = z.object({ versionNotes: z.string().trim().max(2000) }).strict();

export const demotionQuerySchema = z.object({ dryRun: queryBoolean });

export type ContentItemFilterInput = z.infer<typeof contentItemFilterSchema>;
export type UpdateContentItemInput = z.infer<typeof updateContentItemSchema>;
