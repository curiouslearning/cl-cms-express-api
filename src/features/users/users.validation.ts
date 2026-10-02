import { z } from 'zod';
import { ROLES } from '@/shared/auth/auth';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email());

export const userEmailParamsSchema = z.object({ email: emailSchema });

export const createUserSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES).default('user'),
  note: z.string().trim().max(500).nullable().default(null),
  autoAddManifest: z.uuid().nullable().default(null),
});

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES),
    note: z.string().trim().max(500).nullable(),
    autoAddManifest: z.uuid().nullable(),
  })
  .partial()
  .strict();

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
