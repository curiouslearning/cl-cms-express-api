import { defineTool, withNextStep, type ToolContext, type ToolModule } from '@/features/mcp';
import { AppError, NotFoundError } from '@/shared/http/errors';
import type { AppsService } from '../apps.service';
import { NOT_A_LANGUAGE_APP } from './apps.tool-schemas';
import { adminInputs, appDeletedOutputSchema, appOutputSchema } from './apps.admin-tool-schemas';

export interface AppsAdminToolsDeps {
  /** The apps service the REST routes use. */
  apps: Pick<AppsService, 'createApp' | 'updateApp' | 'deleteApp'>;
  /** REST's body limit for `/api/apps` in bytes: the largest definition or uploaded schema a tool takes (FR-009). */
  maxDocumentBytes: number;
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false } as const;

const APP_IDS = 'Call apps_list for the schema app ids.';
/** What only an admin may do, said in every description (the tools are hidden from everyone else). */
const ADMIN_ONLY = 'Admin only: an edit token whose owner is an admin, as REST keeps this to admins.';

/**
 * `call`, with the apps services' refusals made fit for a model: an unknown app names apps_list, and a 422 (an
 * invalid definition, a schema fetch that failed) becomes a VALIDATION refusal with REST's message and details, as
 * the gameplay data tools do (PIN P11). Conflicts keep REST's message and details through the core mapping.
 */
const refused = async <T>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (error: unknown) {
    if (error instanceof NotFoundError) throw withNextStep(error, APP_IDS);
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
export function appsAdminTools({ apps, maxDocumentBytes }: AppsAdminToolsDeps): ToolModule {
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
    ],
  };
}
