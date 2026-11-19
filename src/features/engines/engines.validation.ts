import { z } from 'zod';
import { ORIENTATIONS } from './engines.types';

/** Content slugs flow into ZIP names, storage keys and on-device paths, so they are strict. */
export const contentSlugSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Must use lowercase letters, digits and hyphens')
  .max(64);

export const engineSlugParamsSchema = z.object({ slug: contentSlugSchema });

/** Body of PATCH /api/engines/:slug: orientation and/or cacheable (spec 029), at least one. */
export const updateEngineSchema = z
  .object({ orientation: z.enum(ORIENTATIONS).optional(), cacheable: z.boolean().optional() })
  .refine((body) => body.orientation !== undefined || body.cacheable !== undefined, {
    message: 'At least one of orientation or cacheable',
  });

const permanentConfirmation = z.literal(true, {
  error: 'Confirm that this permanent slug cannot be renamed, deleted, or reused',
});

export const reserveEngineSlugSchema = z.object({
  slug: contentSlugSchema,
  confirmed: permanentConfirmation,
});

export const reserveCoreSlugSchema = z.object({
  slug: contentSlugSchema,
  confirmed: permanentConfirmation,
});

/** Body of POST /api/core-slugs. */
export const reserveCoreSlugRequestSchema = reserveCoreSlugSchema.extend({ engineSlug: contentSlugSchema });

export const coreSlugParamsSchema = z.object({ engineSlug: contentSlugSchema, slug: contentSlugSchema });

export const coreSlugQuerySchema = z.object({ engineSlug: contentSlugSchema.optional() });

export type UpdateEngineInput = z.infer<typeof updateEngineSchema>;
export type ReserveEngineSlugInput = z.infer<typeof reserveEngineSlugSchema>;
export type ReserveCoreSlugInput = z.infer<typeof reserveCoreSlugSchema>;
