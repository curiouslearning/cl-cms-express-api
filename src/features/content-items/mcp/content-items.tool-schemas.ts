import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { CHANNELS, CONTENT_KINDS } from '../content-items.types';
import { contentItemFilterSchema, contentItemIdParamsSchema, updateContentItemSchema } from '../content-items.validation';

const id = contentItemIdParamsSchema.shape.id.describe('The version id (a UUID), as content_items_list gives it.');

/**
 * One version, as `GET /api/content-items/:id` answers it, plus the two live fields (PIN P1, P2: the same data as REST,
 * plus `newest` and `inLiveRevision`; REST doesn't change).
 */
export const contentItemOutputSchema = z.object({
  id: z.string().describe('The version id: what content_items_get and content_items_update_notes take.'),
  kind: z
    .enum(CONTENT_KINDS)
    .describe('engine (the shared runtime of a game), core (a book of a three-tier engine) or lang (a language pack).'),
  engineSlug: z.string(),
  engineTitle: z.string().describe(`The engine's title, set by its first upload. ${TYPED_TEXT}`),
  engineHasCoreLevel: z.boolean(),
  bookSlug: z.string().nullable().describe('The book of a core or a book language pack; null otherwise.'),
  bookTitle: z.string().nullable().describe(`The book's title, set by its first upload; null without a book. ${TYPED_TEXT}`),
  langCode: z.string().nullable().describe('The language of a language pack (what the tools take as "language"); null for an engine or a book.'),
  languageDisplayName: z.string().nullable(),
  version: z.number().describe('The version number within its slot (the same engine, book and language): 1, 2, ...'),
  versionNotes: z.string().describe(`The version's notes, from its upload or a later edit. ${TYPED_TEXT}`),
  status: z
    .enum(CHANNELS)
    .describe(
      'The old development/production channel. Publishing no longer uses it (a version ships when a manifest pins it) and it is being removed: read pinnedBy, newest and inLiveRevision instead.',
    ),
  size: z.number().describe('The ZIP size in bytes.'),
  filename: z.string().describe(`The uploaded ZIP's file name. ${TYPED_TEXT}`),
  hasIcon: z.boolean(),
  uploadedBy: z.string().nullable().describe("The uploader's email (PIN P10: shown as REST shows it)."),
  promotedBy: z.string().nullable().describe('Who promoted it under the old channel flow, or null.'),
  promotedAt: z.string().nullable(),
  createdAt: z.string(),
  newest: z
    .boolean()
    .describe('True for the newest version of its slot. It ships only once a manifest pins it (pinnedBy); a newer upload is never sent on its own.'),
  inLiveRevision: z
    .boolean()
    .describe('True when the live (last published) revision uses this version: what devices get now.'),
  pinnedBy: z
    .array(z.object({ id: z.string(), name: z.string().describe(TYPED_TEXT), langCode: z.string() }))
    .optional()
    .describe('The manifests that pin this version (game_manifests_get shows them); absent when none does. A pinned version cannot be deleted. The language manifest pins what the next Publish ships.'),
});

/** The REST list filters, with `language` for `langCode` (the server's rule) and no `status` (PIN P5). */
export const listContentItemsInput = z
  .object({
    kind: contentItemFilterSchema.shape.kind.describe('Only versions of this kind: engine, core or lang.'),
    engineSlug: contentItemFilterSchema.shape.engineSlug.describe('Only the versions of this engine (engines_list gives the slugs).'),
    language: contentItemFilterSchema.shape.langCode.describe('Only the language packs of this language code (languages_list gives the codes).'),
  })
  .strict();

export const contentItemIdInput = z.object({ id }).strict();

/** The REST patch body (strict: only the notes) plus the version to change. */
export const updateNotesInput = updateContentItemSchema
  .extend({
    id,
    versionNotes: updateContentItemSchema.shape.versionNotes.describe(
      'The new notes, which replace the old ones (trimmed, at most 2000 characters; an empty text clears them).',
    ),
  })
  .strict();

export const contentItemsOutput = z.object({ contentItems: z.array(contentItemOutputSchema) });
