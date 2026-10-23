import { z } from 'zod';
import { ROLES } from '@/shared/auth/auth';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

/** Exactly one of an allowlisted email or a role (mock sign-in only). */
export const signInSchema = z.union([
  z.object({ email: emailSchema }).strict(),
  z.object({ role: z.enum(ROLES) }).strict(),
]);

export type SignInInput = z.infer<typeof signInSchema>;

/** Longest ID token accepted (Firebase tokens are about 1 kB; custom claims are capped at 1 kB). */
export const MAX_ID_TOKEN_LENGTH = 16_384;

/** Firebase sign-in: exactly one ID token (spec 012). */
export const firebaseSignInSchema = z.object({ idToken: z.string().min(1).max(MAX_ID_TOKEN_LENGTH) }).strict();
