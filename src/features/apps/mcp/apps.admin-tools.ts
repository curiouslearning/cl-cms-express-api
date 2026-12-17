import { defineTool, withNextStep, type ToolContext, type ToolModule } from '@/features/mcp';
import { AppError, NotFoundError } from '@/shared/http/errors';
import type { SchemaVersionsService } from '../apps.schema-versions.service';
import type { AppsService } from '../apps.service';
import { NOT_A_LANGUAGE_APP } from './apps.tool-schemas';
import {
  adminInputs,
  appDeletedOutputSchema,
  appOutputSchema,
  checkResultOutputSchema,
  importResultOutputSchema,
  savedVersionOutputSchema,
} from './apps.admin-tool-schemas';
import { schemaVersionOutputSchema } from './apps.tool-schemas';

export interface AppsAdminToolsDeps {
  /** The apps service the REST routes use. */
  apps: Pick<AppsService, 'createApp' | 'updateApp' | 'deleteApp'>;
  /** The schema versions service the REST routes use. */
  versions: Pick<SchemaVersionsService, 'check' | 'importSchema' | 'save' | 'activate'>;
  /** REST's body limit for `/api/apps` in bytes: the largest definition or uploaded schema a tool takes (FR-009). */
  maxDocumentBytes: number;
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false } as const;
/** Stores nothing, so repeating it is safe; REST keeps it for admins, so it is not a `read` tool. */
const STORES_NOTHING = { readOnlyHint: false, destructiveHint: false, idempotentHint: true } as const;
/** The active version again records nothing; it changes what the apps are served at once (no Publish), so a client asks first. */
const SERVED_AT_ONCE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true } as const;

const APP_IDS = 'Call apps_list for the schema app ids.';
/** No tool lists an app's schema versions; apps_list shows the newest one. */
const REVISIONS = "apps_list gives the app's latestSchemaRevision, its newest schema revision.";
/** The schema versions service's message for a revision the app does not have (`revisionNotFound`). */
const UNKNOWN_REVISION = / has no schema revision \d+$/;
/** What only an admin may do, said in every description (the tools are hidden from everyone else). */
const ADMIN_ONLY = 'Admin only: an edit token whose owner is an admin, as REST keeps this to admins.';

/**
 * `call`, with the apps services' refusals made fit for a model: an unknown app names apps_list for the app ids, an
 * unknown revision of an app points to its latestSchemaRevision, and a 422 (an
 * invalid definition, a schema fetch that failed) becomes a VALIDATION refusal with REST's message and details, as
 * the gameplay data tools do (PIN P11). Conflicts keep REST's message and details through the core mapping.
 */
const refused = async <T>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (error: unknown) {
    if (error instanceof NotFoundError) throw withNextStep(error, UNKNOWN_REVISION.test(error.message) ? REVISIONS : APP_IDS);
    if (error instanceof AppError && error.status === 422) throw new AppError(400, 'VALIDATION_ERROR', error.message, error.details);
    throw error;
  }
};

const touch = (ctx: ToolContext, appId: string): void => {
  ctx.touched([appId], 'appId');
};

/**
 * The admin tools for schema apps and their schema versions (Git Issue #113): REST's admin-only `/api/apps` writes,
 * on the services the routes use, for an `edit` token whose owner is an admin (`requires: admin`).
 */
export function appsAdminTools({ apps, versions, maxDocumentBytes }: AppsAdminToolsDeps): ToolModule {
  const inputs = adminInputs(maxDocumentBytes);
  return {
    tools: [
      defineTool({
        name: 'apps_create',
        title: 'Register a schema app',
        description: `Registers a schema app, as POST /api/apps does: a game whose gameplay data the CMS stores and checks against a JSON Schema. name (unique) and url are needed; engineSlug links it to the game engine whose gameplay data schema it holds (an engine has at most one app); definition gives it a first schema, saved as revision 1 and made active (leave it out and save one later with apps_save_schema_version). The answer is the app as apps_list and GET /api/apps/:id show it; its id is what the other apps_ tools take as appId. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.createApp,
        outputSchema: appOutputSchema,
        annotations: WRITE,
        requires: 'admin',
        handler: async (ctx, { name, url, engineSlug, definition }) => {
          const created = await refused(
            apps.createApp(
              { name, url, ...(engineSlug === undefined ? {} : { engineSlug }), ...(definition === undefined ? {} : { definition }) },
              ctx.user.email,
            ),
          );
          touch(ctx, created.id);
          return created;
        },
      }),
      defineTool({
        name: 'apps_update',
        title: 'Change a schema app',
        description: `Changes a schema app's name, URL or engine link, as PATCH /api/apps/:id does; what is left out stays. engineSlug links the app to an engine (an engine has at most one app: an engine linked to another app is a CONFLICT naming it), null unlinks it. Its schema is changed with apps_save_schema_version, never here. The answer is the app. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.updateApp,
        outputSchema: appOutputSchema,
        annotations: WRITE,
        requires: 'admin',
        handler: async (ctx, { appId, name, url, engineSlug }) => {
          touch(ctx, appId);
          const input = {
            ...(name === undefined ? {} : { name }),
            ...(url === undefined ? {} : { url }),
            ...(engineSlug === undefined ? {} : { engineSlug }),
          };
          return refused(apps.updateApp(appId, input, ctx.user.email));
        },
      }),
      defineTool({
        name: 'apps_delete',
        title: 'Delete a schema app',
        description: `Deletes a schema app with its schema versions, as DELETE /api/apps/:id does. An app that still has gameplay data documents is a CONFLICT: delete them first with app_contents_delete. There is no undo. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.appIdOnly,
        outputSchema: appDeletedOutputSchema,
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
        requires: 'admin',
        handler: async (ctx, { appId }) => {
          touch(ctx, appId);
          await refused(apps.deleteApp(appId));
          return { appId, deleted: true as const };
        },
      }),
      defineTool({
        name: 'apps_check_schema',
        title: 'Check a schema definition',
        description: `Checks a schema definition (the CMS's own form of a JSON Schema) against the app's latest version, as POST /api/apps/:id/schema/check does: ok, its errors and warnings, the compiled JSON Schema, and the schemaVersion to use (versionSuggestion: a breaking change needs a major bump). Stores nothing. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.checkSchema,
        outputSchema: checkResultOutputSchema,
        annotations: STORES_NOTHING,
        requires: 'admin',
        handler: async (ctx, { appId, definition }) => {
          touch(ctx, appId);
          return refused(versions.check(appId, definition));
        },
      }),
      defineTool({
        name: 'apps_import_schema',
        title: 'Import a JSON Schema as a definition',
        description: `Converts a JSON Schema into the CMS's own form and checks it, as POST /api/apps/:id/schema/import does: from "upload" takes it as schema; from "app-url" fetches the app's own content-schema.json once. Stores nothing: save the answer's definition with apps_save_schema_version (pass importedFrom: { source, sourceUrl } from this answer). A schema that cannot be fetched or converted is VALIDATION. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.importSchema,
        outputSchema: importResultOutputSchema,
        annotations: STORES_NOTHING,
        requires: 'admin',
        handler: async (ctx, input) => {
          touch(ctx, input.appId);
          const body = input.from === 'upload' ? { from: input.from, schema: input.schema } : { from: input.from };
          return refused(versions.importSchema(input.appId, body));
        },
      }),
      defineTool({
        name: 'apps_save_schema_version',
        title: 'Save a schema version',
        description: `Saves a definition as the app's next schema version, as POST /api/apps/:id/schema/versions does. The version is not active until apps_activate_schema_version; an app's first version is activated at once. baseRevision is the latest revision your definition starts from (apps_list gives latestSchemaRevision; null for an app without a schema): another save since then is a CONFLICT. A definition equal to the latest version's saves nothing and answers that version with created false. A definition that fails the check is VALIDATION with its errors (apps_check_schema shows them first). ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.saveVersion,
        outputSchema: savedVersionOutputSchema,
        annotations: WRITE,
        requires: 'admin',
        handler: async (ctx, { appId, definition, baseRevision, importedFrom }) => {
          touch(ctx, appId);
          const input = { definition, baseRevision, ...(importedFrom === undefined ? {} : { importedFrom }) };
          const { created, version } = await refused(versions.save(appId, input, ctx.user.email));
          return { ...version, created };
        },
      }),
      defineTool({
        name: 'apps_activate_schema_version',
        title: 'Activate a schema version',
        description: `Makes a schema version the app's active one, as POST /api/apps/:id/schema/versions/:revision/activate does: documents are then checked against it on save, and the game is served each document's live version for it at once, with no separate publish step. A version some document has no version for is a CONFLICT listing those documents (prepare and save them with app_contents_prepare_version and app_contents_update first). The active version again answers it and records nothing. ${ADMIN_ONLY} ${NOT_A_LANGUAGE_APP}`,
        inputSchema: inputs.activateVersion,
        outputSchema: schemaVersionOutputSchema,
        annotations: SERVED_AT_ONCE,
        requires: 'admin',
        handler: async (ctx, { appId, revision }) => {
          touch(ctx, appId);
          return refused(versions.activate(appId, revision, ctx.user.email));
        },
      }),
    ],
  };
}
