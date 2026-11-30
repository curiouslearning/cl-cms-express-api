import { defineTool, withNextStep, type ToolModule } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import type { RequirementsService } from '../requirements.service';
import { requirementListOutput, requirementsCheckInput, requirementsCheckOutput, requirementsScopeInput } from './requirements.tool-schemas';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** An unknown engine, book or language, or no list, with a next step that names the right tools (the generic hint speaks of assets). */
const steered = async <T>(call: Promise<T>, nextStep: string): Promise<T> => {
  try {
    return await call;
  } catch (error: unknown) {
    if (error instanceof NotFoundError) throw withNextStep(error, nextStep);
    throw error;
  }
};

/**
 * The requirements read tools (CLT-159, PIN P3: the list in force and its check in one language; versions, the log and
 * every write stay REST-only, for admins). They answer what the REST reads answer for the same engine, book and language.
 */
export function requirementsTools(service: Pick<RequirementsService, 'get' | 'check'>): ToolModule {
  return {
    tools: [
      defineTool({
        name: 'requirements_get',
        title: "Get a game's asset requirements",
        description:
          "The asset requirements in force for a game engine, or for one of its books: what a language's library must have for the game (rules such as \"at least 26 letters, each with audio\"). An engine's list is its active version, or its built-in draft (only ftm has one). A book's list holds only its additions and replacements on top of its engine's; a book without one of its own answers NOT_FOUND, and requirements_check then uses the engine's list.",
        inputSchema: requirementsScopeInput,
        outputSchema: requirementListOutput,
        annotations: READ,
        requires: 'read',
        handler: async (_ctx, { engineSlug, coreSlug }) => {
          const list = await steered(
            service.get({ engineSlug, coreSlug: coreSlug ?? null }),
            'Check the slugs with engines_list and engines_list_cores; an engine or book with no list has none to show (requirements_check still answers, with no-requirements).',
          );
          return { ...list, savedAt: list.savedAt?.toISOString() ?? null };
        },
      }),
      defineTool({
        name: 'requirements_check',
        title: 'Check a language against a game',
        description:
          "Checks one language's library against the requirements of a game engine, or of one of its books (its engine's list with the book's on top): each rule with how many items match, pass and are still needed, and the items that fail a check. status is the worst rule: complete, warnings or blocking; no-requirements when neither has a list. Stores nothing.",
        inputSchema: requirementsCheckInput,
        outputSchema: requirementsCheckOutput,
        annotations: READ,
        requires: 'read',
        handler: (_ctx, { engineSlug, coreSlug, language }) =>
          steered(
            service.check({ engineSlug, coreSlug: coreSlug ?? null }, language),
            'Check the engine and book with engines_list and engines_list_cores, and the language code with languages_list.',
          ),
      }),
    ],
  };
}
