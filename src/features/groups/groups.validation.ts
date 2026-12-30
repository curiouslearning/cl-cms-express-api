import { z } from 'zod';
import { GROUP_STATUSES } from './groups.types';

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
  .object({ name: nameSchema.optional(), description: descriptionSchema.optional(), status: z.enum(GROUP_STATUSES).optional(), expectedVersion: expectedVersionSchema.optional() })
  .strict();

export const groupParamsSchema = z.object({ id: z.uuid() });

export const groupManifestParamsSchema = z.object({ id: z.uuid(), manifestId: z.uuid() });

/** `GET /`: `?status=`, and `?manifestId=`, the groups that list this manifest. */
export const listGroupsQuerySchema = z.object({ status: z.enum(GROUP_STATUSES).optional(), manifestId: z.uuid().optional() }).strict();

/** The body of giving a manifest; none is the same as `{}`. */
export const giveManifestSchema = z.object({ expectedVersion: expectedVersionSchema.optional() }).strict();

/** `?expectedVersion=` of taking a manifest away. */
export const expectedVersionQuerySchema = z.object({ expectedVersion: z.coerce.number().pipe(expectedVersionSchema).optional() }).strict();

export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
