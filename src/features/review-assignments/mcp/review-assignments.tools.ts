import { z } from 'zod';
import { RECORDED_TYPES } from '@/features/library';
import { defineTool, mayCall, TYPED_TEXT, withNextStep, type ToolContext, type ToolModule } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import type { ReviewAssignmentsService, Viewer } from '../review-assignments.service';
import { ASSIGNMENT_KINDS, ASSIGNMENT_STATES, CHECK_SUBJECTS, CHECKLISTS, VERDICTS } from '../review-assignments.types';
import { assignmentShape, listAssignmentsQuerySchema } from '../review-assignments.validation';

const listShape = listAssignmentsQuerySchema.shape;

const createInput = z
  .object({
    ...assignmentShape,
    language: assignmentShape.language.describe('The language code, as languages_list gives it (any case).'),
    selection: assignmentShape.selection.describe(
      'Which assets: a type, optionally only those in one review state or (changed) those whose content changed since their review, and a range (from, to, both included, at most 500) of library_list_assets sorted by text, counted from 1 after the review filter. A range past the end stops at the end.',
    ),
    checklist: assignmentShape.checklist.describe('What is asked about each asset. text: is the text right; audio: is each recording right; text-audio: both.'),
    dueOn: assignmentShape.dueOn.describe('The last day for the review, YYYY-MM-DD, in UTC; today or later.'),
    title: assignmentShape.title.describe('Made from the language, the type and the range when left out.'),
    reviewerEmail: z.string().trim().min(1).max(200).describe('The email of an active admin or editor of the CMS. Ask the person you work for who should review; no tool lists who can.'),
  })
  .strict();

const listInput = z
  .object({
    language: listShape.language.describe('Only this language.'),
    reviewer: listShape.reviewer.describe('Only one person\'s: "me" for the token\'s owner, or a user id (only for a token that reads names: an edit token whose owner has an editor role).'),
    state: listShape.state.describe('Only assignments in this state.'),
    limit: z.number().int().min(1).max(100).default(50).describe('Page size, 1 to 100 (default 50).'),
    offset: z.number().int().min(0).default(0).describe('Assignments to skip (default 0).'),
  })
  .strict();

const assignment = z.object({
  id: z.string(),
  kind: z.enum(ASSIGNMENT_KINDS),
  language: z.string(),
  title: z.string().describe(TYPED_TEXT),
  checklist: z.enum(CHECKLISTS),
  reviewer: z
    .object({ id: z.string(), email: z.string(), canReview: z.boolean().describe('False once the person was removed or is no longer an editor: a signed-in editor has to give the assignment to someone else.') })
    .nullable()
    .describe('Null unless the token is an edit token whose owner has an editor role.'),
  dueOn: z.string(),
  state: z.enum(ASSIGNMENT_STATES).describe('done: every check is answered. overdue: not done and the due day has ended (UTC).'),
  progress: z.object({ items: z.number(), done: z.number(), problems: z.number() }).describe('Counted in assets: all, those with every check answered, those with a problem.'),
  createdAt: z.string(),
  createdBy: z.string().nullable().describe('Null as reviewer is.'),
});

const listOutput = z.object({ items: z.array(assignment), total: z.number(), limit: z.number(), offset: z.number() });

const getOutput = assignment.extend({
  items: z.array(
    z.object({
      assetId: z.string(),
      type: z.enum(RECORDED_TYPES),
      text: z.string().describe(TYPED_TEXT),
      deleted: z.boolean(),
      checks: z.array(
        z.object({
          id: z.string(),
          subject: z.enum(CHECK_SUBJECTS),
          soundId: z.string().nullable().describe('The sound of a letter whose recording the check is about.'),
          verdict: z.enum(VERDICTS).nullable().describe('Null while open. ok set the review state nativeReviewed, problem problemFound; skipped set none.'),
          comment: z.string().nullable().describe(TYPED_TEXT),
          answeredAt: z.string().nullable(),
          answeredBy: z.string().nullable().describe('The email of who gave the answer. Null as reviewer is.'),
        }),
      ),
    }),
  ),
});

const viewerOf = (ctx: ToolContext): Viewer => ({ id: ctx.user.id, names: mayCall(ctx, 'edit') });
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };

/** The review assignment tools (Git Issue #62): the service the REST routes call. Changing, cancelling and answering are a person's, in the CMS. */
export function reviewAssignmentsTools(service: ReviewAssignmentsService): ToolModule {
  return {
    tools: [
      defineTool({
        name: 'review_assignments_create',
        title: 'Assign a review',
        description:
          'Asks one person to review a range of a language\'s letters, syllables, words or sentences by a date. The assets are fixed now: what is added to the library later does not join. The person answers in the CMS, signed in; a Yes sets the asset\'s or recording\'s review state to nativeReviewed, a problem to problemFound. leftOut counts assets without a recording when only audio is asked about. Nobody is emailed. A signed-in editor can change or cancel it in the CMS; no tool can.',
        inputSchema: createInput,
        outputSchema: z.object({ assignment, leftOut: z.number() }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        requires: 'edit',
        handler: async (ctx, { reviewerEmail, ...input }) => {
          try {
            const created = await service.create({ ...input, reviewer: { email: reviewerEmail } }, ctx.user);
            ctx.touched([created.assignment.id], 'assignmentId');
            return created;
          } catch (error: unknown) {
            throw error instanceof NotFoundError ? withNextStep(error, 'Check the language code with languages_list.') : error;
          }
        },
      }),
      defineTool({
        name: 'review_assignments_list',
        title: 'List review assignments',
        description:
          'The review assignments with their progress, a page at a time: overdue ones first, then open ones, both by due date, then done and cancelled ones, the newest first. Narrow by language, reviewer or state.',
        inputSchema: listInput,
        outputSchema: listOutput,
        annotations: readOnly,
        requires: 'read',
        handler: (ctx, input) => service.list(input, viewerOf(ctx)),
      }),
      defineTool({
        name: 'review_assignments_get',
        title: 'Get a review assignment',
        description:
          'One review assignment with every asset (at most 500), its checks, and what the reviewer answered: ok, problem or skipped, with their comment. Use it to find what a reviewer reported; an asset\'s whole review history is library_list_reviews.',
        inputSchema: z.object({ id: z.uuid().describe('The assignment id, as review_assignments_list gives it.') }).strict(),
        outputSchema: getOutput,
        annotations: readOnly,
        requires: 'read',
        handler: async (ctx, { id }) => {
          try {
            return await service.get(id, viewerOf(ctx));
          } catch (error: unknown) {
            throw error instanceof NotFoundError ? withNextStep(error, 'Call review_assignments_list for the ids.') : error;
          }
        },
      }),
    ],
  };
}
