import { z } from 'zod';
import { ASSET_TYPES } from '@/shared/data/asset-registry';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

const language = z.string().trim().min(1, 'Language is required').max(64);

export const summaryQuerySchema = z.object({ language });

/** `limit` 1-200 (default 50), `offset` >= 0; other query parameters are ignored. */
export const listQuerySchema = z.object({
  language,
  type: z.enum(ASSET_TYPES),
  q: z.string().normalize('NFC').trim().max(100).optional(),
  tag: z.string().normalize('NFC').trim().max(40).optional(),
  audio: z.enum(['missing', 'linked']).optional(),
  /** `any`, `none` or an app id (an id that is not an app is a 400, checked by the service). */
  usedBy: z.union([z.enum(['any', 'none']), z.uuid()]).optional(),
  sort: z.enum(['text', 'updatedAt']).default('text'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type ListQuery = z.infer<typeof listQuerySchema>;

const languageCode = z.string().trim().min(1, 'Language code is required').max(64);

/** A syllable's text: trimmed, 1-100 characters. */
const syllableText = z.string().normalize('NFC').trim().min(1, 'Text is required').max(100);

export const createSyllableSchema = z.object({ languageCode, text: syllableText }).strict();
/** The language is immutable. */
export const updateSyllableSchema = z.object({ text: syllableText }).partial().strict();
export const languageQuerySchema = z.object({ language });

export type CreateSyllableInput = z.infer<typeof createSyllableSchema>;
export type UpdateSyllableInput = z.infer<typeof updateSyllableSchema>;

/** A sentence's text: trimmed, 1-500 characters. */
const sentenceText = z.string().normalize('NFC').trim().min(1, 'Text is required').max(500);
/** Trimmed, at most 500 characters; empty or null means "no gloss". */
const gloss = z
  .string()
  .normalize('NFC')
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === '' ? null : value));

/**
 * The field schemas of the library's own assets, shared with the MCP tools (which add their own descriptions on top),
 * so a limit changed here changes there.
 */
export const libraryFields = { syllableText, sentenceText, gloss } as const;

export const createSentenceSchema = z.object({ languageCode, text: sentenceText, gloss: gloss.optional() }).strict();
/** The language is immutable. */
export const updateSentenceSchema = z.object({ text: sentenceText, gloss }).partial().strict();

export type CreateSentenceInput = z.infer<typeof createSentenceSchema>;
export type UpdateSentenceInput = z.infer<typeof updateSentenceSchema>;

export const createSnapshotSchema = z.object({ languageCode }).strict();

/** `?language=` and the page: `limit` 1-200 (default 50), `offset` >= 0. */
export const snapshotListQuerySchema = z.object({
  language,
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateSnapshotInput = z.infer<typeof createSnapshotSchema>;
