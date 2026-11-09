import { z } from 'zod';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

const languageCode = z.string().trim().min(1, 'Language code is required').max(64);

/** `?language=` is required on every list; other query parameters are ignored. */
export const languageQuerySchema = z.object({ language: languageCode });

const label = z.string().normalize('NFC').trim().min(1, 'Label is required').max(100);
/** Unicode NFC, trimmed; empty means "no IPA". */
const ipa = z
  .string()
  .normalize('NFC')
  .trim()
  .max(100)
  .nullable()
  .transform((value) => (value === '' ? null : value));

export const createPhonemeSchema = z.object({ languageCode, label, ipa: ipa.optional() }).strict();

/** The language is immutable. */
export const updatePhonemeSchema = z.object({ label, ipa }).partial().strict();

export type CreatePhonemeInput = z.infer<typeof createPhonemeSchema>;
export type UpdatePhonemeInput = z.infer<typeof updatePhonemeSchema>;

export const soundParamsSchema = z.object({ id: z.uuid(), soundId: z.uuid() });

/** Public audio paths (spec 011). */
export const publicSoundAudioParamsSchema = z.object({ graphemeId: z.uuid(), soundId: z.uuid() });
export const publicWordAudioParamsSchema = z.object({ wordId: z.uuid() });
export const publicGraphemeImageParamsSchema = z.object({ graphemeId: z.uuid() });

const text = z.string().normalize('NFC').trim().min(1, 'Text is required').max(100);
const notes = z.string().normalize('NFC').trim().max(1000);

export const createGraphemeSchema = z.object({ languageCode, text, notes: notes.default('') }).strict();
/** The language is immutable. */
export const updateGraphemeSchema = z.object({ text, notes }).partial().strict();

const sortOrder = z.number().int().min(0).max(1_000_000);

export const createSoundSchema = z.object({ phonemeId: z.uuid() }).strict();
export const updateSoundSchema = z.object({ phonemeId: z.uuid(), sortOrder }).partial().strict();

export type CreateGraphemeInput = z.infer<typeof createGraphemeSchema>;
export type UpdateGraphemeInput = z.infer<typeof updateGraphemeSchema>;
export type CreateSoundInput = z.infer<typeof createSoundSchema>;
export type UpdateSoundInput = z.infer<typeof updateSoundSchema>;

/** Sound ids, in order; a sound may repeat. */
const segments = z.array(z.uuid()).max(100);

/** Trimmed, at most 500 characters; empty or null means "no gloss". */
const gloss = z
  .string()
  .normalize('NFC')
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === '' ? null : value));

/** At most 20 tags of 1 to 40 trimmed characters, no duplicates, order kept. */
const tags = z
  .array(z.string().normalize('NFC').trim().min(1, 'A tag cannot be blank').max(40))
  .max(20)
  .refine((list) => new Set(list).size === list.length, 'Tags must be unique');

export const createWordSchema = z.object({ languageCode, text, segments, gloss: gloss.optional(), tags: tags.optional() }).strict();
/** `segments` and `tags` replace the whole list; the language is immutable. */
export const updateWordSchema = z.object({ text, segments, gloss, tags }).partial().strict();

export type CreateWordInput = z.infer<typeof createWordSchema>;

/**
 * The field schemas of phonics assets, shared with the MCP tools of the library (which add their own descriptions on
 * top), so a limit changed here changes there: REST and tools cannot drift apart.
 */
export const phonicsFields = { phonemeLabel: label, ipa, graphemeText: text, graphemeNotes: notes, wordText: text, gloss, tags } as const;
export type UpdateWordInput = z.infer<typeof updateWordSchema>;
