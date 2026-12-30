import { z } from 'zod';
import { defineTool, mayCall, withNextStep, type RegisteredTool } from '@/features/mcp';
import { CodedConflictError, ForbiddenError } from '@/shared/http/errors';
import { REVIEW_STATES } from '../library.reviews.repository';
import { contentMarker, reviewComment } from '../library.validation';
import { currentReviewSchema, exactlyOne, page, refShape, withAssetRef } from './library.tool-schemas';
import { resolveAssetId, type LibraryToolDeps } from './library.tool-support';

const state = z.enum(REVIEW_STATES);

/** One entry of the history (REST `AssetReview`). */
const reviewSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  audioVersionId: z.string().nullable().describe('The recording the entry is about; null for the asset itself.'),
  state: state.nullable().describe('Null for a comment that changed no state.'),
  comment: z.string().nullable(),
  via: z.enum(['session', 'bearer']).describe('session: a person signed in to the CMS. bearer: a token.'),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
});

const listReviewsOutputSchema = z.object({
  id: z.string(),
  review: currentReviewSchema.nullable().describe("The asset's own state; null for a ui_text, which has its own approval."),
  contentMarker: z.string().nullable().describe('Opaque: names the content as it is now, not the content you read before this call. Send library_add_review the marker of the library_get_asset answer you checked; this one only when you read the content after it. Null for a ui_text.'),
  recordings: z.array(
    z.object({ id: z.string(), soundId: z.string().nullable(), version: z.number(), current: z.boolean(), note: z.string().nullable(), review: currentReviewSchema }),
  ),
  reviews: z.array(reviewSchema).describe('A page of the history, newest first.'),
  total: z.number().describe('All entries of the asset and its recordings.'),
  limit: z.number(),
  offset: z.number(),
});

const addReviewInputSchema = z
  .object({
    ...refShape,
    audioVersionId: z.uuid().optional().describe('A recording version (an id under "recordings" of library_list_reviews), to review that recording. Give it instead of id or key.'),
    state: state.optional().describe('A token may set "aiChecked" only; a person sets the others.'),
    comment: reviewComment.optional().describe('What the check found, at most 500 characters. May be sent without a state.'),
    contentMarker: contentMarker.optional().describe('The contentMarker of the library_get_asset answer you checked, for a recording too: when the content changed since, nothing is stored (CONFLICT). Always send it with a state. The marker of library_list_reviews will do only when you read it before the content.'),
  })
  .strict()
  .refine((value) => (value.audioVersionId === undefined ? exactlyOne(value) : value.id === undefined && value.key === undefined), {
    message: 'Give exactly one of "id", "key" or "audioVersionId"',
  });

/** The review tools (Git Issue #40): the states and history of an asset and its recordings, and what a token may add. */
export function reviewTools(deps: LibraryToolDeps): RegisteredTool[] {
  const { read, reviews, audioVersions } = deps.library;
  return [
    defineTool({
      name: 'library_list_reviews',
      title: 'Review state and history of an asset',
      description:
        'The review state of an asset (notReviewed, aiChecked, nativeReviewed or problemFound) and of each of its recording versions, and the history of states and comments of both, newest first, a page at a time (limit, offset, total). changedSince: true means the asset\'s text, gloss, picture, sounds, segments or derived pronunciation changed after the state was set, of the asset or of the recording (tags, notes and recordings do not count). Information only: it does not change what apps are served. createdBy is shown only to an edit token whose owner has an editor role. Find assets by state with library_list_assets (review). A deleted asset is NOT_FOUND here; its history is kept and read through the CMS\'s REST API.',
      inputSchema: withAssetRef(page),
      outputSchema: listReviewsOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      requires: 'read',
      handler: async (ctx, input) => {
        const id = await resolveAssetId(deps, input);
        const { review, contentMarker: marker } = await read.detail(id);
        const recordings = await audioVersions.list(id, false);
        const { items, ...paging } = await reviews.list(id, { limit: input.limit, offset: input.offset }, mayCall(ctx, 'edit'));
        return {
          id,
          review,
          contentMarker: marker,
          recordings: recordings.map(({ id: versionId, soundId, version, current, note, review: own }) => ({ id: versionId, soundId, version, current, note, review: own })),
          reviews: items,
          ...paging,
        };
      },
    }),
    defineTool({
      name: 'library_add_review',
      title: 'Record an AI check or a comment',
      description:
        'Adds an entry to the review history of an asset (id or key) or of one recording version (audioVersionId): the state "aiChecked", a comment, or both. It never sets "nativeReviewed", "problemFound" or "notReviewed", and never replaces a "nativeReviewed" or "problemFound" a person set: those are FORBIDDEN. When you find a problem, say it in a comment; a person decides. Send the contentMarker of the library_get_asset answer you checked: CONFLICT means the content changed since, so read it again. Not for a ui_text.',
      inputSchema: addReviewInputSchema,
      outputSchema: reviewSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const target = input.audioVersionId === undefined ? { assetId: await resolveAssetId(deps, input) } : { audioVersionId: input.audioVersionId };
        try {
          const review = await reviews.add(target, { state: input.state, comment: input.comment, contentMarker: input.contentMarker }, ctx.user);
          ctx.touched([review.assetId, ...(review.audioVersionId === null ? [] : [review.audioVersionId])]);
          return review;
        } catch (error: unknown) {
          // No other token can: the reason already says what this one may do.
          if (error instanceof ForbiddenError) throw withNextStep(error, null);
          throw error instanceof CodedConflictError ? withNextStep(error, 'Call library_get_asset again, check the new content, then send the contentMarker of that answer.') : error;
        }
      },
    }),
  ];
}
