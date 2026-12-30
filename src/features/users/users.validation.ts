import { z } from 'zod';
import { ROLES } from '@/shared/auth/auth';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email());

export const userEmailParamsSchema = z.object({ email: emailSchema });

/** `""` and null both mean "none". */
const optionalNote = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === '' ? null : value));

/** Which languages a reviewer covers (Git Issue #61): codes, repeats dropped; whether they exist is the service's check. */
const reviewLanguages = z
  .array(z.string().trim().toLowerCase().min(1).max(64))
  .max(200)
  .transform((codes) => [...new Set(codes)]);

const manifestRef = z.union([z.uuid(), z.literal('').transform(() => null), z.null()]);

export const createUserSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES).default('user'),
  note: optionalNote.default(null),
  /** Omitted = the all-development manifest; null or "" = none. */
  autoAddManifest: manifestRef.optional(),
  reviewLanguages: reviewLanguages.optional(),
});

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES),
    note: optionalNote,
    autoAddManifest: manifestRef,
    reviewLanguages,
    /** The review languages the admin saw (Git Issue #61): refused once they are others, in any order. */
    expectedReviewLanguages: reviewLanguages,
  })
  .partial()
  /** The user's role as the admin saw it (Git Issue #61), in every change (#183): refused once it is another. */
  .extend({ expectedRole: z.enum(ROLES) })
  .strict();

/** Who `GET /api/users` lists (issue #117); `active` keeps the answer clients had before. */
export const listUsersQuerySchema = z.object({
  status: z.enum(['active', 'deactivated', 'all']).default('active'),
});

export type UserListStatus = z.infer<typeof listUsersQuerySchema>['status'];
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
