import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { createAppSchema, idParamsSchema, revisionParamsSchema, saveSchemaVersionSchema, updateAppSchema } from '../apps.validation';
import { appSummaryOutputSchema, problemOutputSchema, schemaVersionOutputSchema } from './apps.tool-schemas';

/**
 * The admin tools' schemas (Git Issue #113): the REST bodies of `/api/apps` (apps.validation.ts) with the path
 * parameters as fields, so a bad input is refused with REST's messages. The deprecated `schema` field of a create or
 * update body is left out: new clients save schema versions instead.
 */

const appId = idParamsSchema.shape.id.describe("The schema app's id (a UUID), as apps_list gives it.");

/**
 * A definition or uploaded schema above REST's `/api/apps` body limit, measured as compact JSON, is refused (FR-009):
 * `/api/mcp` takes 8 MB, so without this a tool could store what REST never would.
 */
export const withinBytes = (maxBytes: number) => (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxBytes;
const tooLarge = (maxBytes: number): string => `It is larger than ${String(maxBytes)} bytes as compact JSON, the most REST's /api/apps takes`;

const name = createAppSchema.shape.name.describe(`The app's name (at most 100 characters), unique among the schema apps. ${TYPED_TEXT}`);
const url = createAppSchema.shape.url.describe('Where the game is served: an absolute http or https URL, without a user name or password.');
const engineSlug = createAppSchema.shape.engineSlug.describe(
  'The game engine (engines_list gives the slugs, e.g. "ftm") whose gameplay data schema this app holds. An engine has at most one app.',
);

export const adminInputs = (maxBytes: number) => {
  const definition = (what: string) =>
    createAppSchema.shape.definition.unwrap().refine(withinBytes(maxBytes), tooLarge(maxBytes)).describe(what);
  return {
    createApp: z
      .object({
        name,
        url,
        engineSlug: engineSlug.optional(),
        definition: definition(
          "The app's first schema, in the CMS's own form (apps_get_schema shows an app's as definition). It is checked, saved as revision 1 and made active. Leave it out to create the app without a schema and save one later.",
        ).optional(),
      })
      .strict(),
    updateApp: z
      .object({
        appId,
        name: updateAppSchema.shape.name.unwrap().optional().describe(`A new name, unique among the schema apps. ${TYPED_TEXT}`),
        url: updateAppSchema.shape.url.unwrap().optional().describe('A new URL: absolute http or https, without a user name or password.'),
        engineSlug: updateAppSchema.shape.engineSlug
          .unwrap()
          .optional()
          .describe('Links the app to this engine (an engine has at most one app); null unlinks it. Leave it out to keep the link.'),
      })
      .strict(),
    appIdOnly: z.object({ appId }).strict(),
    checkSchema: z
      .object({
        appId,
        definition: definition("The schema to check, in the CMS's own form (apps_get_schema shows the active one as definition)."),
      })
      .strict(),
    // REST's discriminated union, with the app; REST's `jsonObject` check cannot be described in JSON Schema, so the
    // uploaded schema is a record (the same rule: an object, never an array or null).
    importSchema: z.discriminatedUnion('from', [
      z
        .object({
          appId,
          from: z.literal('upload').describe('Import the JSON Schema sent as schema.'),
          schema: z
            .record(z.string(), z.unknown())
            .refine(withinBytes(maxBytes), tooLarge(maxBytes))
            .describe('The JSON Schema to import (draft 2020-12, as a game ships it in content-schema.json).'),
        })
        .strict(),
      z
        .object({ appId, from: z.literal('app-url').describe("Fetch the app's own content-schema.json once (the app's schemaUrl) and import it.") })
        .strict(),
    ]),
    saveVersion: z
      .object({
        appId,
        definition: definition('The schema to save, in the CMS\'s own form: apps_check_schema checks it first, apps_import_schema makes one from a JSON Schema.'),
        baseRevision: saveSchemaVersionSchema.shape.baseRevision.describe(
          "The app's latest revision your definition starts from (apps_list gives latestSchemaRevision); null for an app without a schema. A save from an older revision is a CONFLICT.",
        ),
        importedFrom: saveSchemaVersionSchema.shape.importedFrom.describe(
          'When the definition came from apps_import_schema: its source and sourceUrl, recorded with the version.',
        ),
      })
      .strict(),
    activateVersion: z
      .object({
        appId,
        revision: z
          .number()
          .int()
          .min(revisionParamsSchema.shape.revision.minValue ?? 1)
          .describe('The schema revision to activate (1, 2, ...), as apps_save_schema_version answered it.'),
      })
      .strict(),
  };
};

// ---- Outputs: what the REST routes answer ----------------------------------------------------------------------------

/** One app, as `GET /api/apps/:id` answers it. */
export const appOutputSchema = appSummaryOutputSchema.extend({
  schema: z.record(z.string(), z.unknown()).describe("The active schema version's compiled JSON Schema ({} while the app has none)."),
  createdBy: z.string().describe('The email of the admin who created the app.'),
  schemaUrl: z.string().describe('Where the app serves its own schema, derived from url (used by an import from the app URL).'),
  schemaFetchedAt: z.string().nullable().describe('When the schema in force was fetched from the app; null when it was uploaded or built in the CMS.'),
  schemaProblems: z.array(problemOutputSchema).optional().describe('Only when schemaStatus is needs-import: why.'),
});

/** What `POST …/schema/check` answers (never a 422). */
export const checkResultOutputSchema = z.object({
  ok: z.boolean().describe('True when the definition has no errors: it could be saved.'),
  errors: z.array(problemOutputSchema).describe('What stops the definition from being saved.'),
  warnings: z.array(problemOutputSchema).describe('Problems that do not stop it.'),
  compiled: z.record(z.string(), z.unknown()).nullable().describe('The JSON Schema documents would be checked against; null when there are errors.'),
  publicSchema: z.record(z.string(), z.unknown()).nullable(),
  versionSuggestion: schemaVersionOutputSchema.shape.versionSuggestion.describe(
    'The schemaVersion to use against the latest version: a breaking change needs a major bump.',
  ),
});

/** What `POST …/schema/import` answers: the converted definition, checked; nothing is saved. */
export const importResultOutputSchema = checkResultOutputSchema.extend({
  definition: z.record(z.string(), z.unknown()).describe('The imported schema in the CMS\'s own form: save it with apps_save_schema_version.'),
  source: z.enum(['import-upload', 'import-app-url']),
  sourceUrl: z.string().nullable(),
});

/** A save's answer: the version, and whether it was new (false: the definition equals the latest version's). */
export const savedVersionOutputSchema = schemaVersionOutputSchema.extend({
  created: z.boolean().describe('False when the definition equals the latest version\'s: nothing was saved, and this is that version.'),
});

export const appDeletedOutputSchema = z.object({ appId: z.string(), deleted: z.literal(true) });
