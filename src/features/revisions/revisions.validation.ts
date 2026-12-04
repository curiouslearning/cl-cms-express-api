import { z } from 'zod';

/** `POST /api/revisions`: no body or `{}`; any field (a bucket name included) is refused (AC12). */
export const publishRequestSchema = z.object({}).strict();
export type PublishRequest = z.infer<typeof publishRequestSchema>;

/** `/api/revisions/{number}`: a positive whole number that fits the integer column (spec 036). */
export const revisionNumberParamsSchema = z.object({
  number: z
    .string()
    .regex(/^[1-9]\d{0,8}$/, 'must be a positive whole number')
    .transform(Number),
});

/** `GET /api/revisions`: `limit` 1-200 (default 50), `offset` >= 0, like the library lists (spec 036 I11). */
export const revisionListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
});
export type RevisionListQuery = z.infer<typeof revisionListQuerySchema>;

/** `GET /api/revisions/{number}`: `include=json` adds the stored JSON (admins only). */
export const revisionDetailQuerySchema = z.object({ include: z.enum(['json']).optional() });
