import { z } from 'zod';
import { REBUILD_MODES } from './publishing.types';

/** Body of POST /api/publishing/rebuild-requests; an absent body means a fresh full rebuild. */
export const rebuildRequestSchema = z
  .object({
    mode: z.enum(REBUILD_MODES).default('full'),
    fresh: z.boolean().default(true),
  })
  .strict();

export type RebuildRequestInput = z.infer<typeof rebuildRequestSchema>;
