import { z } from 'zod';

export const createDraftPreviewSchema = z.object({ contentId: z.uuid().optional() }).strict();
