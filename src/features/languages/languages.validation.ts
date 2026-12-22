import { z } from 'zod';
import { LANGUAGE_DIRECTIONS, LANGUAGE_SCRIPTS, languageStatus } from './languages.status';

export const languageCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Lang code must be lowercase letters, digits and hyphens (e.g. "haitian-creole")')
  .max(64);

export const languageCodeParamsSchema = z.object({ code: languageCodeSchema });

const script = z.enum(LANGUAGE_SCRIPTS);
const direction = z.enum(LANGUAGE_DIRECTIONS);

/** Unknown keys, `status` included, are refused: a language is created as a draft and moves through `/:code/status`. */
export const createLanguageSchema = z
  .object({
    code: languageCodeSchema,
    displayName: z.string().trim().min(1, 'Display name is required').max(100),
    // No default: the service copies the display name into an empty or missing native name (Git Issue #152).
    displayNameNative: z.string().trim().max(100).describe('Trimmed; when empty or missing, the display name is copied into it.').optional(),
    description: z.string().trim().max(1000).default(''),
    script: script.default('Latin'),
    direction: direction.default('ltr'),
  })
  .strict();

/** The code is immutable; empty display names are ignored rather than blanking the field. */
export const updateLanguageSchema = z
  .object({
    displayName: z.string().trim().max(100),
    displayNameNative: z.string().trim().max(100),
    description: z.string().trim().max(1000),
    script,
    direction,
  })
  .partial()
  .strict();

/** The body of `POST /:code/status`. An unknown status value is a 400, never a 409. */
export const changeStatusSchema = z.object({ status: languageStatus.schema }).strict();

/** `?status=draft,active`: a comma-separated list of statuses; an unknown or empty element is a 400. */
export const listLanguagesQuerySchema = z.object({
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(languageStatus.schema).min(1))
    .optional(),
});

export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;
export type CreateLanguageInput = z.infer<typeof createLanguageSchema>;
export type UpdateLanguageInput = z.infer<typeof updateLanguageSchema>;
