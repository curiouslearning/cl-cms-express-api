import { z } from 'zod';
import { GAME_MANIFEST_PURPOSES, GAME_MANIFEST_STATES } from './game-manifests.types';

/** A manifest's name: trimmed, 1 to 200 characters (data-model.md). */
export const manifestNameSchema = z.string().trim().min(1).max(200);

/** Up to 2000 characters. */
export const manifestDescriptionSchema = z.string().max(2000);

/** The manifest version a change was based on (research R6). */
export const expectedVersionSchema = z.number().int().positive();

/** `language` is accepted here and refused by the service (422 `LANGUAGE_PURPOSE`): a language has exactly one. */
export const createGameManifestSchema = z
  .object({
    purpose: z.enum(GAME_MANIFEST_PURPOSES),
    langCode: z.string().min(1).max(64),
    name: manifestNameSchema,
    description: manifestDescriptionSchema.optional(),
  })
  .strict();

export const updateGameManifestSchema = z
  .object({
    name: manifestNameSchema.optional(),
    description: manifestDescriptionSchema.optional(),
    expectedVersion: expectedVersionSchema.optional(),
  })
  .strict();

export type CreateGameManifestInput = z.infer<typeof createGameManifestSchema>;
export type UpdateGameManifestInput = z.infer<typeof updateGameManifestSchema>;

/** `GET /`: `?language=&purpose=&state=`. */
export const listGameManifestsQuerySchema = z
  .object({
    language: z.string().trim().toLowerCase().pipe(z.string().regex(/^[a-z0-9][a-z0-9-]*$/u).max(64)).optional(),
    purpose: z.enum(GAME_MANIFEST_PURPOSES).optional(),
    state: z.enum(GAME_MANIFEST_STATES).optional(),
  })
  .strict();

/** `?include=checks` adds each game's asset check (T013). */
export const readGameManifestQuerySchema = z.object({ include: z.literal('checks').optional() }).strict();

export const gameManifestParamsSchema = z.object({ id: z.uuid() });

/** `?expectedVersion=` of a delete. */
export const expectedVersionQuerySchema = z.object({ expectedVersion: z.coerce.number().pipe(expectedVersionSchema).optional() }).strict();

/** `<engine>` or `<engine>:<book>` (DEVSPEC 21.1). */
const appKeySchema = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?$/u, 'An app key is <engine> or <engine>:<book>: lower-case letters, digits and hyphens');

export const gameManifestEntryParamsSchema = gameManifestParamsSchema.extend({ appKey: appKeySchema });

export const gameManifestPinParamsSchema = gameManifestEntryParamsSchema.extend({ kind: z.enum(['engine', 'core', 'lang']) });

export const addGameManifestEntrySchema = z.object({ appKey: appKeySchema, expectedVersion: expectedVersionSchema.optional() }).strict();

/** Null, empty or whitespace only is the default title; at most 200 characters once trimmed. */
export const changeGameManifestEntrySchema = z
  .object({
    enabled: z.boolean().optional(),
    title: z.string().trim().max(200).nullable().optional(),
    expectedVersion: expectedVersionSchema.optional(),
  })
  .strict();

export const pinGameManifestEntrySchema = z.object({ itemId: z.string().min(1).max(200), expectedVersion: expectedVersionSchema.optional() }).strict();

/** `POST /:id/promotion` and `/:id/demotion` (#122): no body, `{}`, or the version the change is based on. */
export const stateChangeSchema = z.object({ expectedVersion: expectedVersionSchema.optional() }).strict();

export const orderGameManifestSchema = z.object({ appKeys: z.array(appKeySchema).max(500), expectedVersion: expectedVersionSchema.optional() }).strict();
