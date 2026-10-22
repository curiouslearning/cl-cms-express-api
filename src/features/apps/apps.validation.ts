import { z } from 'zod';
import { definitionSchema } from './apps.definition';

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

/**
 * `definition`: the app's first schema version (spec 017). Deprecated: `schema` (imported), or neither (fetched from
 * the app, contract v2 §4).
 */
export const createAppSchema = z
  .object({ name, url, schema: schema.optional(), definition: definitionSchema.optional() })
  .strict()
  .refine((body) => body.schema === undefined || body.definition === undefined, {
    message: 'Send either a definition or a schema, not both',
    path: ['definition'],
  });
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

// Schema versions (spec 017, contract §8.1) -----------------------------------------------------------------------

/** A revision in a path: an integer ≥ 1 (400 otherwise). */
export const revisionParamsSchema = z.object({ id: z.uuid(), revision: z.coerce.number().int().min(1) });

const importedFrom = z
  .object({ source: z.enum(['import-upload', 'import-app-url']), sourceUrl: z.string().trim().max(2048).optional() })
  .strict();

export const saveSchemaVersionSchema = z
  .object({ definition: definitionSchema, baseRevision: z.number().int().min(1).nullable(), importedFrom: importedFrom.optional() })
  .strict();

export const checkDefinitionSchema = z.object({ definition: definitionSchema }).strict();

export const importSchemaSchema = z.discriminatedUnion('from', [
  z.object({ from: z.literal('upload'), schema: jsonObject('The schema') }).strict(),
  z.object({ from: z.literal('app-url') }).strict(),
]);

export type SaveSchemaVersionInput = z.infer<typeof saveSchemaVersionSchema>;
export type ImportSchemaInput = z.infer<typeof importSchemaSchema>;
