import { z } from 'zod';

export const createLearnerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email().transform((email) => email.toLowerCase()),
});

export const learnerIdParamsSchema = z.object({
  id: z.uuid(),
});

export type CreateLearnerInput = z.infer<typeof createLearnerSchema>;
