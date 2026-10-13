import { z } from 'zod';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

const languageCode = z.string().trim().min(1, 'Language code is required').max(64);

/** `?language=` is required on every list; other query parameters are ignored. */
export const languageQuerySchema = z.object({ language: languageCode });

const label = z.string().trim().min(1, 'Label is required').max(100);
/** Trimmed; empty means "no IPA". */
const ipa = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .transform((value) => (value === '' ? null : value));

export const createPhonemeSchema = z.object({ languageCode, label, ipa: ipa.optional() }).strict();

/** The language is immutable. */
export const updatePhonemeSchema = z.object({ label, ipa }).partial().strict();

export type CreatePhonemeInput = z.infer<typeof createPhonemeSchema>;
export type UpdatePhonemeInput = z.infer<typeof updatePhonemeSchema>;
