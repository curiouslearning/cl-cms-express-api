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

const manifestRef = z.union([z.uuid(), z.literal('').transform(() => null), z.null()]);

export const createUserSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES).default('user'),
  note: optionalNote.default(null),
  /** Omitted = the all-development manifest; null or "" = none. */
  autoAddManifest: manifestRef.optional(),
});

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES),
    note: optionalNote,
    autoAddManifest: manifestRef,
  })
  .partial()
  .strict();

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
