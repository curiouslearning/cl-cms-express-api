import { z } from 'zod';

/** `POST /api/revisions`: no body or `{}`; any field (a bucket name included) is refused (AC12). */
export const publishRequestSchema = z.object({}).strict();
export type PublishRequest = z.infer<typeof publishRequestSchema>;
