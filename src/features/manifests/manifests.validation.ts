import { z } from 'zod';
import { CHANNELS } from '@/features/content-items';
import { MANIFEST_TYPES } from './manifests.types';

export const manifestIdParamsSchema = z.object({ id: z.uuid() });

export const manifestEntrySchema = z.object({
  engineSlug: z.string().trim().min(1),
  bookSlug: z.string().trim().default(''),
  langCode: z.string().trim().min(1),
  channel: z.enum(CHANNELS).default('production'),
  pinnedVersion: z.number().int().positive().nullable().default(null),
  title: z.string().trim().min(1).nullable().default(null),
  userType: z.string().trim().min(1).nullable().default(null),
  cacheable: z.boolean().default(true),
});

const manifestFields = {
  name: z.string().trim().min(1, 'Missing name').max(200),
  langCode: z.string().trim().max(64),
  displayName: z.string().trim().max(200),
  displayNameNative: z.string().trim().max(200),
  description: z.string().trim().max(2000),
  enabled: z.boolean(),
  entries: z.array(manifestEntrySchema).max(500),
};

export const createManifestSchema = z
  .object({
    type: z.enum(MANIFEST_TYPES).default('language'),
    name: manifestFields.name,
    langCode: manifestFields.langCode.default(''),
    displayName: manifestFields.displayName.default(''),
    displayNameNative: manifestFields.displayNameNative.default(''),
    description: manifestFields.description.default(''),
    enabled: manifestFields.enabled.default(true),
    entries: manifestFields.entries.default([]),
  })
  .refine((m) => m.type !== 'language' || m.langCode !== '', {
    path: ['langCode'],
    message: 'Language manifests need a langCode',
  });

export const updateManifestSchema = z
  .object({ type: z.enum(MANIFEST_TYPES), ...manifestFields })
  .partial()
  .strict();

export const validateEntriesSchema = z.object({ entries: manifestFields.entries });

export type CreateManifestInput = z.infer<typeof createManifestSchema>;
export type UpdateManifestInput = z.infer<typeof updateManifestSchema>;
