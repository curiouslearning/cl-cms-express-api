import { z } from 'zod';
import { REVIEW_STATES } from '@/features/library';
import { TYPED_TEXT } from '@/features/mcp';
import { ROLES } from '@/shared/auth/auth';
import { CHANNELS, CONTENT_KINDS } from '../content-items.types';
import { contentItemFilterSchema, contentItemIdParamsSchema, provenanceQuerySchema, updateContentItemSchema } from '../content-items.validation';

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

/** Git Issue #58: every list of the provenance is capped (PRD R-38: results are size-limited). */
export const PROVENANCE_DEFAULT_ITEMS = 50;
export const PROVENANCE_MAX_ITEMS = 200;

export const provenanceInput = z
  .object({
    id,
    revision: provenanceQuerySchema.shape.revision.describe(
      'The revision to read instead of the newest one that shipped the version (NOT_FOUND when it did not ship it).',
    ),
    language: provenanceQuerySchema.shape.langCode.describe(
      'Only this language (its code). An engine or a book ships in many languages: its assets are listed only when one language is left.',
    ),
    maxItems: z
      .number()
      .int()
      .min(1)
      .max(PROVENANCE_MAX_ITEMS)
      .default(PROVENANCE_DEFAULT_ITEMS)
      .describe(
        `At most this many languages, games per language and assets: 1 to ${String(PROVENANCE_MAX_ITEMS)}, default ${String(PROVENANCE_DEFAULT_ITEMS)}. Each list has a ...Total count and a ...Truncated flag. reviewStates counts every asset.`,
      ),
  })
  .strict();

const recordedReview = {
  state: z.enum(REVIEW_STATES),
  changedSince: z.boolean().describe('The asset had changed since that review.'),
};

export const provenanceOutput = z.object({
  itemId: z.string(),
  origin: z
    .object({
      kind: z.literal('upload'),
      snapshotId: z.null().describe('An uploaded ZIP is not built from a snapshot.'),
      uploadedAt: z.string(),
      uploadedBy: z
        .object({
          userId: z.string().nullable(),
          role: z.enum(ROLES).nullable().describe('The role the upload was made with (an upload token acts as a contributor); null = not recorded.'),
        })
        .nullable()
        .describe('Who uploaded it, as user id and role (never the email).'),
      sha256: z.string().nullable().describe('SHA-256 of the uploaded ZIP; null = not recorded (uploaded before this was kept).'),
    })
    .describe('Where the ZIP came from.'),
  published: z
    .object({
      revision: z.number(),
      publishedAt: z.string(),
      rollbackOf: z.number().nullable().describe('The revision a rollback put back; the record is that revision\'s.'),
      live: z.boolean(),
      languages: z.array(
        z.object({
          langCode: z.string(),
          apps: z.array(z.string()).describe('The games that used the version there (at most maxItems).'),
          appsTotal: z.number(),
          appsTruncated: z.boolean(),
          record: z
            .object({
              snapshotId: z.string().nullable().describe('The library snapshot; null when these games used no library asset.'),
              reviewStates: z.record(z.enum(REVIEW_STATES), z.number()).describe('How many of the assets were in each review state.'),
              assets: z
                .array(
                  z.object({
                    key: z.string(),
                    audioFingerprint: z.string().nullable().describe('The audio it had, as in the snapshot; null without audio.'),
                    review: z.object(recordedReview),
                    recordings: z
                      .array(z.object({ soundId: z.string().nullable(), version: z.number().nullable(), ...recordedReview }))
                      .describe('The recordings it served: one, or one per sound of a letter; version null = no version was kept.'),
                  }),
                )
                .nullable()
                .describe('By key (at most maxItems); null when several languages are answered: call again with one.'),
              assetsTotal: z.number(),
              assetsTruncated: z.boolean(),
            })
            .nullable()
            .describe('Null = not recorded: published before this was kept, or it could not be worked out then.'),
        }),
      ),
      languagesTotal: z.number(),
      languagesTruncated: z.boolean(),
    })
    .nullable()
    .describe('The Publish or rollback that shipped the version last, or the revision asked for; null when none did.'),
});
