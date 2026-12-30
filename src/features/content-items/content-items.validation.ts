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
    // Language codes are stored lower-case, so the filter is case-insensitive.
    langCode: z.string().trim().toLowerCase().min(1),
  })
  .partial();

export const updateContentItemSchema = z.object({ versionNotes: z.string().trim().max(2000) }).strict();

export const demotionQuerySchema = z.object({ dryRun: queryBoolean });

/** Git Issue #58: an older Publish, and one language (codes are stored lower-case). */
export const provenanceQuerySchema = z
  .object({ revision: z.coerce.number().int().min(1).max(2_147_483_647), langCode: z.string().trim().toLowerCase().min(1) })
  .partial();

/** `?force=true` deletes a version the live revision uses (spec 035, CLT-213 AC11). */
export const deleteVersionQuerySchema = z.object({ force: queryBoolean });

/** Body of POST /api/content-items/:id/previews; absent = development. */
export const createPreviewSchema = z.object({ channel: z.enum(CHANNELS).default('development') }).strict();

export type ContentItemFilterInput = z.infer<typeof contentItemFilterSchema>;
export type UpdateContentItemInput = z.infer<typeof updateContentItemSchema>;

// ── Uploads (multipart fields) ──────────────────────────────────────────────

const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Must use lowercase letters, digits and hyphens')
  .max(64);

/** Multipart sends "" for empty fields; treat it as absent. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema.optional());

const versionNotes = z.string().trim().max(2000).default('');

export const uploadFieldsSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('engine'),
      engineSlug: slug,
      versionNotes,
      title: optional(z.string().trim().max(200)),
      urlTemplate: optional(z.string().trim().max(500)),
      userType: optional(z.string().trim().max(32)),
      hasCoreLevel: optional(z.enum(['true', 'false'])),
      orientation: optional(z.enum(['portrait', 'landscape', 'auto'])),
    })
    .strict(),
  z
    .object({
      kind: z.literal('core'),
      engineSlug: slug,
      bookSlug: slug,
      versionNotes,
      bookTitle: optional(z.string().trim().max(200)),
    })
    .strict(),
  z
    .object({
      kind: z.literal('lang'),
      engineSlug: slug,
      langCode: z.string().trim().toLowerCase().min(1).max(64),
      bookSlug: optional(slug),
      versionNotes,
    })
    .strict(),
]);

export type UploadFields = z.infer<typeof uploadFieldsSchema>;

/** IETF draft-ietf-httpapi-idempotency-key-header: 1–200 visible ASCII characters. */
export const idempotencyKeySchema = z.string().regex(/^[\x21-\x7E]{1,200}$/, 'Idempotency-Key must be 1–200 visible ASCII characters');
