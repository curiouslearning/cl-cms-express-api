import { defineTool, withNextStep, type ToolContext, type ToolModule } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import type { RequirementsService } from '../requirements.service';
import type { Scope, VersionView } from '../requirements.types';
import { toRules } from '../requirements.validation';
import {
  requirementImportOutput,
  requirementsActivateInput,
  requirementsCheckOutput,
  requirementsDryRunInput,
  requirementsImportInput,
  requirementsSaveInput,
  requirementVersionOutput,
} from './requirements.tool-schemas';

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false } as const;
const ADMIN_ONLY = 'Admin only: an edit token whose owner is an admin, as REST keeps this to admins.';
const SCOPE_STEP = 'Check the engine and book with engines_list and engines_list_cores.';
const LANGUAGE_STEP = 'Check the language code with languages_list.';

/**
 * The next step for the requirements service's NOT_FOUND messages: an unknown engine or book, or an unknown language,
 * names the tools that list them; an unknown version gets none (no tool lists a list's versions or shows its latest).
 */
const nextStepFor = (message: string): string | null => {
  if (message.startsWith('Unknown language ')) return LANGUAGE_STEP;
  if (message.startsWith('No version ')) return null;
  return SCOPE_STEP;
};

const steered = async <T>(call: Promise<T>): Promise<T> => {
  try {
    return await call;
  } catch (error: unknown) {
    if (error instanceof NotFoundError) throw withNextStep(error, nextStepFor(error.message));
    throw error;
  }
};

/** The scope, logged as `engineSlug` (and `coreSlug` for a book) on the tool's write line. */
const scopeOf = (ctx: ToolContext, engineSlug: string, coreSlug: string | undefined): Scope => {
  ctx.touched([engineSlug], 'engineSlug');
  if (coreSlug !== undefined) ctx.touched([coreSlug], 'coreSlug');
  return { engineSlug, coreSlug: coreSlug ?? null };
};

const viewOut = (version: VersionView) => ({ ...version, savedAt: version.savedAt.toISOString() });

/**
 * The requirements admin tools (Git Issue #113): REST's admin-only `/api/requirements` writes, on the service the
 * routes use, for an `edit` token whose owner is an admin (`requires: admin`).
 */
export function requirementsWriteTools(service: Pick<RequirementsService, 'save' | 'activate' | 'dryRun' | 'importFile'>): ToolModule {
  return {
    tools: [
      defineTool({
        name: 'requirements_save',
        title: "Save a game's asset requirements",
        description: `Saves the asset requirements of a game engine, or of one of its books, as the next version, as POST /api/requirements/:slug[/cores/:core] does. A list's first version is in force at once; a later one waits for requirements_activate. requirements_get shows the list in force; requirements_dry_run checks rules against a language before you save them. ${ADMIN_ONLY}`,
        inputSchema: requirementsSaveInput,
        outputSchema: requirementVersionOutput,
        annotations: WRITE,
        requires: 'admin',
        handler: async (ctx, { engineSlug, coreSlug, note, rules, baseRevision }) => {
          const scope = scopeOf(ctx, engineSlug, coreSlug);
          const input = { note, rules: toRules(rules), ...(baseRevision === undefined ? {} : { baseRevision }) };
          return viewOut(await steered(service.save(scope, input, ctx.user.email)));
        },
      }),
      defineTool({
        name: 'requirements_activate',
        title: "Put a version of a game's asset requirements in force",
        description: `Puts a saved version of an engine's or a book's asset requirements in force, as POST …/versions/:revision/activate does; the version in force again changes nothing. Checks and Publish use the list in force from then on. ${ADMIN_ONLY}`,
        inputSchema: requirementsActivateInput,
        outputSchema: requirementVersionOutput,
        // The version in force again records nothing; a list in force is never served to the apps (DEVSPEC 6.3.1).
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        requires: 'admin',
        handler: async (ctx, { engineSlug, coreSlug, revision }) =>
          viewOut(await steered(service.activate(scopeOf(ctx, engineSlug, coreSlug), revision, ctx.user.email))),
      }),
      defineTool({
        name: 'requirements_dry_run',
        title: 'Check unsaved asset requirements',
        description: `Checks one language's library against rules that are not saved, in place of the engine's or the book's own list, as POST …/dry-run does: the answer is requirements_check's. Stores nothing. ${ADMIN_ONLY}`,
        inputSchema: requirementsDryRunInput,
        outputSchema: requirementsCheckOutput,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        requires: 'admin',
        handler: async (ctx, { engineSlug, coreSlug, language, rules }) =>
          steered(service.dryRun(scopeOf(ctx, engineSlug, coreSlug), language, toRules(rules))),
      }),
      defineTool({
        name: 'requirements_import',
        title: 'Import an asset requirements file',
        description: `Imports an asset-requirements.json file ({ formatVersion: 1, note?, rules }, as an engine or book ZIP carries it) for an engine or a book, as POST …/import does. It is saved like requirements_save (a list's first version is in force at once). A file whose rules equal one of the list's versions saves nothing and answers that version with created false. ${ADMIN_ONLY}`,
        inputSchema: requirementsImportInput,
        outputSchema: requirementImportOutput,
        annotations: WRITE,
        requires: 'admin',
        handler: async (ctx, { engineSlug, coreSlug, file }) => {
          const scope = scopeOf(ctx, engineSlug, coreSlug);
          const { version, created } = await steered(service.importFile(scope, { note: file.note, rules: toRules(file.rules) }, ctx.user.email));
          return { ...viewOut(version), created };
        },
      }),
    ],
  };
}
