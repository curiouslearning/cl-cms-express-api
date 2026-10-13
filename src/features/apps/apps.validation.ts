import { z } from 'zod';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

const isHttpUrl = (value: string): boolean => {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const name = z.string().trim().min(1, 'Name is required').max(100);
const hasNoCredentials = (value: string): boolean => {
  try {
    const parsed = new URL(value);
    return parsed.username === '' && parsed.password === '';
  } catch {
    return true;
  }
};

/** Credentials in an app URL would leak into `schemaUrl`, schema fetches and error messages (contract §4). */
const url = z
  .string()
  .trim()
  .max(2048)
  .refine(isHttpUrl, 'URL must be an absolute http or https URL')
  .refine(hasNoCredentials, 'URL must not contain a username or password');

/** A JSON object (not an array, not null); its content is checked by the service. */
export const jsonObject = (what: string) =>
  z.custom<Record<string, unknown>>(
    (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
    `${what} must be a JSON object`,
  );

const schema = jsonObject('The schema');

/** Without `schema`, the API fetches it from the app (contract v2 §4). */
export const createAppSchema = z.object({ name, url, schema: schema.optional() }).strict();
export const updateAppSchema = z.object({ name, url, schema }).partial().strict();

export type CreateAppInput = z.infer<typeof createAppSchema>;
export type UpdateAppInput = z.infer<typeof updateAppSchema>;

export const contentParamsSchema = z.object({ id: z.uuid(), contentId: z.uuid() });
export const publicContentParamsSchema = z.object({ contentId: z.uuid() });

/** `?lang=` narrows a content list to one language (an unknown one lists nothing); other parameters are ignored. */
export const contentListQuerySchema = z.object({ lang: z.string().trim().min(1).max(64).optional() });

const langCode = z.string().trim().min(1, 'Language code is required').max(64);
const data = jsonObject('The content document');

export const createContentSchema = z.object({ name, langCode, data }).strict();
/** Every PATCH re-validates the resulting document against the app's current schema. */
export const updateContentSchema = z.object({ name, langCode, data }).partial().strict();

export type CreateContentInput = z.infer<typeof createContentSchema>;
export type UpdateContentInput = z.infer<typeof updateContentSchema>;
