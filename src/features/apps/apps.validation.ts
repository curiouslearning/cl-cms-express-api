import { z } from 'zod';
import { definitionSchema, REFERENCE_KINDS } from './apps.definition';

/** Ids are UUIDs; a malformed one is a 400, never a lookup. */
export const idParamsSchema = z.object({ id: z.uuid() });

/** Dismissing a schema proposal names the upload it came from, the one the admin opened (Git Issue #119). */
export const dismissProposalQuerySchema = z.object({ contentItemId: z.uuid() });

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
/** An engine's slug (spec 040): trimmed, 1 to 64 characters; the service checks that the engine exists. */
const engineSlug = z.string().trim().min(1, 'Engine slug is required').max(64);

export const createAppSchema = z
  .object({ name, url, schema: schema.optional(), definition: definitionSchema.optional(), engineSlug: engineSlug.optional() })
  .strict()
  .refine((body) => body.schema === undefined || body.definition === undefined, {
    message: 'Send either a definition or a schema, not both',
    path: ['definition'],
  });
/** `engineSlug: null` unlinks the app from its engine (spec 040). */
export const updateAppSchema = z.object({ name, url, schema, engineSlug: engineSlug.nullable() }).partial().strict();

export type CreateAppInput = z.infer<typeof createAppSchema>;
export type UpdateAppInput = z.infer<typeof updateAppSchema>;

export const contentParamsSchema = z.object({ id: z.uuid(), contentId: z.uuid() });
export const publicContentParamsSchema = z.object({ contentId: z.uuid() });

/** `?lang=` narrows a content list to one language (an unknown one lists nothing); other parameters are ignored. */
export const contentListQuerySchema = z.object({
  lang: z.string().trim().min(1).max(64).optional(),
  /** `?proposed=true`: the proposed documents too (Git Issue #120); any other value is false. */
  proposed: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
});

const langCode = z.string().trim().min(1, 'Language code is required').max(64);
const data = jsonObject('The content document');

/** A target schema revision in a body (spec 017, contract §8.3): an integer ≥ 1; default the active one. */
const schemaRevision = z.number().int().min(1);

export const createContentSchema = z.object({ name, langCode, data, schemaRevision: schemaRevision.optional() }).strict();
/**
 * Contract §8.3 "PATCH rules": `data` writes a content version for the target (`schemaRevision`, default active); a
 * language change without `data` writes one from the target's live version; a rename alone writes none.
 * `schemaRevision` or `basedOnVersionId` without `data` and without a language change is refused (checked here when
 * there is no `langCode` at all, by the service when it is unchanged).
 */
export const updateContentSchema = z
  .object({ name, langCode, data, schemaRevision, basedOnVersionId: z.uuid() })
  .partial()
  .strict()
  .refine((body) => body.data !== undefined || body.langCode !== undefined || (body.schemaRevision === undefined && body.basedOnVersionId === undefined), {
    message: 'schemaRevision and basedOnVersionId need data (or a language change)',
    path: ['data'],
  });

/** `?schemaRevision=` on a content detail: the live version for that revision (contract §8.3); others are ignored. */
export const contentDetailQuerySchema = z.object({
  schemaRevision: z.coerce.number().int().min(1).optional(),
  /** `?draft=true`: the pending draft for the revision instead (Git Issue #120); any other value is false. */
  draft: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
});
export const contentVersionParamsSchema = z.object({ id: z.uuid(), contentId: z.uuid(), versionId: z.uuid() });
/** Prepare a content version for a target revision from one of the content's versions (contract §8.3.2). */
export const prepareContentVersionSchema = z.object({ schemaRevision, fromVersionId: z.uuid().optional() }).strict();

/** Re-resolve (contract §8.3.3): the revision whose live version is re-resolved (default active); `{}` is allowed. */
export const resolveContentSchema = z.object({ schemaRevision: schemaRevision.optional() }).strict();

/**
 * A language version of a document (Git Issue #55): the target language, its document's name (default the source's),
 * the schema revision whose live version is copied (default active), a dry run, and the caller's target items for
 * source items (each applies to every reference to that item).
 */
export const createLanguageVersionSchema = z
  .object({
    langCode,
    name: name.optional(),
    schemaRevision: schemaRevision.optional(),
    dryRun: z.boolean().optional(),
    choices: z
      .array(z.object({ type: z.enum(REFERENCE_KINDS), sourceId: z.uuid(), targetId: z.uuid() }).strict())
      .max(1000)
      .optional(),
  })
  .strict();

export type CreateContentInput = z.infer<typeof createContentSchema>;
export type ResolveContentInput = z.infer<typeof resolveContentSchema>;
export type PrepareContentVersionInput = z.infer<typeof prepareContentVersionSchema>;
export type UpdateContentInput = z.infer<typeof updateContentSchema>;
export type CreateLanguageVersionInput = z.infer<typeof createLanguageVersionSchema>;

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
