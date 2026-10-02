import { z } from 'zod';
import { ROLES } from '@/shared/auth/auth';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

/** Exactly one of an allowlisted email or a role (mock sign-in only). */
export const signInSchema = z.union([
  z.object({ email: emailSchema }).strict(),
  z.object({ role: z.enum(ROLES) }).strict(),
]);

export type SignInInput = z.infer<typeof signInSchema>;
