import { z } from 'zod';
import { languageCodeParamsSchema } from '@/features/languages';
import { RECORDED_TYPES, REVIEW_STATES } from '@/features/library';
import { CHECKLISTS } from './review-assignments.types';

/** The most assets one assignment holds. */
export const MAX_ITEMS = 500;

const title = z.string().normalize('NFC').trim().max(200);
/** A day without a time; whether it has passed is the service's rule. */
const dueOn = z.iso.date();
const reviewerId = z.string().trim().min(1).max(200);
const place = z.number().int().min(1).max(1_000_000);

export const selectionSchema = z
  .object({
    type: z.enum(RECORDED_TYPES),
    /** Only assets in this review state; the range is of the assets it leaves. */
    review: z.enum(REVIEW_STATES).optional(),
    /** A range of the library list's order, from 1, both ends included. */
    from: place,
    to: place,
  })
  .strict()
  .refine(({ from, to }) => to >= from, { path: ['to'], message: 'The range ends before it starts' })
  .refine(({ from, to }) => to - from < MAX_ITEMS, { path: ['to'], message: `An assignment holds at most ${String(MAX_ITEMS)} items` });

/** What REST and the MCP tool share: everything but how the reviewer is named. */
export const assignmentShape = {
  language: languageCodeParamsSchema.shape.code,
  selection: selectionSchema,
  checklist: z.enum(CHECKLISTS),
  dueOn,
  /** Made from the selection when it is blank or left out. */
  title: title.optional(),
};

export const createAssignmentSchema = z.object({ ...assignmentShape, reviewerId }).strict();

export const updateAssignmentSchema = z
  .object({ title: title.min(1).optional(), dueOn: dueOn.optional(), reviewerId: reviewerId.optional(), cancelled: z.literal(true).optional() })
  .strict()
  .refine((change) => Object.values(change).some((value) => value !== undefined), { message: 'Nothing to change' });

export type AssignmentSelection = z.infer<typeof selectionSchema>;
export type CreateAssignmentInput = Omit<z.infer<typeof createAssignmentSchema>, 'reviewerId'> & { reviewer: { id: string } | { email: string } };
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
