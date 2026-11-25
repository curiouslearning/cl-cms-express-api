import { z } from 'zod';
import { languageCodeParamsSchema } from '@/features/languages';
import { APP_STATES } from './language-apps.types';

/** `<engine>` or `<engine>:<book>`, both slugs (spec 026); 200 characters at most. */
export const appKeySchema = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?$/u, 'An app key is <engine> or <engine>:<book>: lower-case letters, digits and hyphens');

/** `/:code/apps/:appKey/...`: the code is parsed as on the other language routes. */
export const languageAppParamsSchema = languageCodeParamsSchema.extend({ appKey: appKeySchema });

export const setAppStateSchema = z.object({ state: z.enum(APP_STATES) }).strict();

/** Null, empty or whitespace only clears the title; at most 200 characters once trimmed. */
export const setAppTitleSchema = z.object({ title: z.string().trim().max(200).nullable() }).strict();

export const setAppOrderSchema = z.object({ appKeys: z.array(appKeySchema).max(500) }).strict();

export type SetAppStateInput = z.infer<typeof setAppStateSchema>;
export type SetAppTitleInput = z.infer<typeof setAppTitleSchema>;
export type SetAppOrderInput = z.infer<typeof setAppOrderSchema>;
