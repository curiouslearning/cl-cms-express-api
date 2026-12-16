import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { createAppSchema, idParamsSchema, updateAppSchema } from '../apps.validation';
import { appSummaryOutputSchema, problemOutputSchema } from './apps.tool-schemas';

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

export const appDeletedOutputSchema = z.object({ appId: z.string(), deleted: z.literal(true) });
