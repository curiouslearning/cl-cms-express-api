import { z } from 'zod';
import { ASSET_TYPES } from '@/shared/data/asset-registry';
import { audioNote } from '@/shared/http/media-types';
import { REVIEW_STATES } from './library.schema';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });
/** A media draft id (Git Issue #83). */
export const draftParamsSchema = z.object({ draftId: z.uuid() });
/** A snapshot's item (#39): the snapshot id is not a UUID, so an unknown or malformed one is a 404. */
export const snapshotItemParamsSchema = z.object({ id: z.string(), assetId: z.uuid() });
/** An audio version id (Git Issue #39). */
export const versionParamsSchema = z.object({ versionId: z.uuid() });

/** A review's comment (Git Issue #40): the same text as a recording's note. */
export const reviewComment = audioNote;
/** The marker a client read with the content it reviews; opaque, so only its size is checked. */
export const contentMarker = z.string().min(1).max(200);
export const reviewSchema = z.object({ state: z.enum(REVIEW_STATES).optional(), comment: reviewComment.nullable().optional(), contentMarker: contentMarker.optional() }).strict();

/** A page of the review history: `limit` 1-200 (default 50), `offset` >= 0. */
export const reviewPageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const language = z.string().trim().min(1, 'Language is required').max(64);

export const summaryQuerySchema = z.object({ language });

/** `limit` 1-200 (default 50), `offset` >= 0; other query parameters are ignored. */
export const listQuerySchema = z.object({
  language,
  type: z.enum(ASSET_TYPES),
  q: z.string().normalize('NFC').trim().max(100).optional(),
  tag: z.string().normalize('NFC').trim().max(40).optional(),
  audio: z.enum(['missing', 'linked']).optional(),
  /** `pending`: items with a picture or recording waiting for review; `none`: items without (Git Issue #83). */
  mediaDrafts: z.enum(['pending', 'none']).optional(),
  /** The asset's own review state, or `changed`: its content changed since its review (Git Issue #40); never a UI text's, which has none. */
  review: z.enum([...REVIEW_STATES, 'changed']).optional(),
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

/** The app's key of a UI text: dot-separated parts of letters, digits, `_` and `-`, up to 200 characters (PIN P16). */
const uiKey = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/u, 'A key is dot-separated parts of letters, digits, _ and -');
/**
 * A UI text, kept exactly as written (PIN P11: spaces at the start or end are part of it, " of {goal} minutes"). Not
 * blank; at most 1,000 characters (PIN P16).
 */
const uiTextValue = z
  .string()
  .normalize('NFC')
  .max(1000)
  .refine((value) => value.trim() !== '', 'Text is required');
/** The most strings one import takes (the app has 139). */
export const MAX_UI_TEXT_IMPORT = 2000;

/** A UI text's fields as the MCP tools take them (piece 3). */
export const uiTextFields = { uiKey, text: uiTextValue } as const;

export const createUiTextSchema = z.object({ languageCode, uiKey, text: uiTextValue }).strict();
/** The language and the key are immutable. */
export const updateUiTextSchema = z.object({ text: uiTextValue }).partial().strict();
/** The app's English file as it is: a flat object of keys and texts, wrapped in `strings`. */
export const importUiTextsSchema = z
  .object({
    strings: z
      .record(uiKey, uiTextValue)
      .refine((strings) => Object.keys(strings).length > 0, 'The file has no strings')
      .refine((strings) => Object.keys(strings).length <= MAX_UI_TEXT_IMPORT, `The file has more than ${String(MAX_UI_TEXT_IMPORT)} strings`),
  })
  .strict();

export type CreateUiTextInput = z.infer<typeof createUiTextSchema>;
export type UpdateUiTextInput = z.infer<typeof updateUiTextSchema>;
export type ImportUiTextsInput = z.infer<typeof importUiTextsSchema>;

export const createSnapshotSchema = z.object({ languageCode }).strict();

/** `?language=` and the page: `limit` 1-200 (default 50), `offset` >= 0. */
export const snapshotListQuerySchema = z.object({
  language,
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateSnapshotInput = z.infer<typeof createSnapshotSchema>;
