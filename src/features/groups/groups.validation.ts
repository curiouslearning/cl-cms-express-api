import { z } from 'zod';

/** 3 to 32 lower-case letters, digits and single inner hyphens (FR-002). */
export const groupCodeSchema = z
  .string()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, 'A group code is lower-case letters, digits and single hyphens between them');

const nameSchema = z.string().trim().min(1).max(200);
const descriptionSchema = z.string().max(2000);

/** The group version a change was based on. */
const expectedVersionSchema = z.number().int().positive();

export const createGroupSchema = z.object({ code: groupCodeSchema, name: nameSchema, description: descriptionSchema.optional() }).strict();

export const updateGroupSchema = z
  .object({ name: nameSchema.optional(), description: descriptionSchema.optional(), expectedVersion: expectedVersionSchema.optional() })
  .strict();

export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
