import { z } from 'zod';

export const languageCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Lang code must be lowercase letters, digits and hyphens (e.g. "haitian-creole")')
  .max(64);

export const languageCodeParamsSchema = z.object({ code: languageCodeSchema });

export const createLanguageSchema = z.object({
  code: languageCodeSchema,
  displayName: z.string().trim().min(1, 'Display name is required').max(100),
  displayNameNative: z.string().trim().max(100).default(''),
  description: z.string().trim().max(1000).default(''),
});

/** The code is immutable; empty display names are ignored rather than blanking the field. */
export const updateLanguageSchema = z
  .object({
    displayName: z.string().trim().max(100),
    displayNameNative: z.string().trim().max(100),
    description: z.string().trim().max(1000),
  })
  .partial()
  .strict();

export type CreateLanguageInput = z.infer<typeof createLanguageSchema>;
export type UpdateLanguageInput = z.infer<typeof updateLanguageSchema>;
