import { z } from 'zod';
import { defineTool, withNextStep, type ToolContext, type ToolModule } from '@/features/mcp';
import { AppError, ConflictError } from '@/shared/http/errors';
import { changeStatusTool } from '@/shared/state-machine';
import { createLanguagesService, type LanguagesServiceDeps } from '../languages.service';
import { languageStatus } from '../languages.status';
import {
  createLanguageInput,
  languageCodeInput,
  languageOutputSchema,
  listLanguagesInput,
  seededSchema,
  updateLanguageInput,
} from './languages.tool-schemas';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** Every languages write names its language in the write log before the call, so a refused attempt is attributed too. */
const touch = (ctx: ToolContext, code: string): void => {
  ctx.touched([code], 'languageCode');
};

const RETIRING =
  'Retiring a language hides it from language pickers and new manifests; its content, existing manifests and published output are untouched, and it is reversible (retired → active).';

/** The languages tools (spec 021 D6, spec 022): reads for any token, writes for an `edit` token of an editor. */
export function languagesTools(deps: LanguagesServiceDeps): ToolModule {
  const service = createLanguagesService(deps);
  return {
    tools: [
      defineTool({
        name: 'languages_list',
        title: 'List languages',
        description:
          'Every content language, with its code (the value every other tool takes as "language"), names, status (draft = in setup, active, retired), the statuses it may move to, script, text direction (ltr or rtl), library counts and how many games use it. Call this first when you do not know the language code. When you are choosing a language to write content into, pass status: ["draft", "active"] (a retired language is hidden from pickers).',
        inputSchema: listLanguagesInput,
        outputSchema: z.object({ languages: z.array(languageOutputSchema) }),
        annotations: READ,
        requires: 'read',
        handler: async (_ctx, { status }) => ({ languages: await service.list(status) }),
      }),
      defineTool({
        name: 'languages_get',
        title: 'Get a language',
        description:
          'One language by code: names, status, the statuses it may move to, script, direction and its completeness counts (graphemes, phonemes, words, sentences).',
        inputSchema: languageCodeInput,
        outputSchema: languageOutputSchema,
        annotations: READ,
        requires: 'read',
        handler: (_ctx, { code }) => service.get(code),
      }),
      defineTool({
        name: 'languages_create',
        title: 'Create a language',
        description:
          'Creates a content language. It always starts as a draft (in setup): a status cannot be given here (use languages_change_status to activate it). The code cannot be changed later, so check it first. script defaults to Latin and direction to ltr. With seedFromTemplate: true the English template words and sentences are copied into it right away, and the result says how many.',
        inputSchema: createLanguageInput,
        outputSchema: z.object({
          language: languageOutputSchema,
          seeded: seededSchema.nullable().describe('What seeding created, or null when seedFromTemplate was false.'),
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
        requires: 'edit',
        handler: async (ctx, { seedFromTemplate, ...input }) => {
          touch(ctx, input.code);
          const language = await service.create(input);
          if (!seedFromTemplate) return { language, seeded: null };
          let seeded;
          try {
            seeded = await service.seedFromTemplate(language.code);
          } catch (error: unknown) {
            // The language exists now: for a refusal (a 4xx) say so, and how to finish (seeding skips what is there),
            // rather than lose the create. A server-side failure (5xx, or not an AppError) passes through: INTERNAL, logged.
            if (!(error instanceof AppError) || error.status >= 500) throw error;
            // Its own next step only: the generic CONFLICT hint ("call the tool again") would send the model back to
            // languages_create, which now answers "already exists".
            throw withNextStep(
              new ConflictError(
                `Language "${language.code}" was created as a draft, but seeding it from the template failed: ${error.message.replace(/\.$/, '')}`,
              ),
              'Call languages_seed_from_template with this code to finish seeding (it skips what is already there); do not call languages_create again.',
            );
          }
          return { language: await service.get(language.code), seeded };
        },
      }),
      defineTool({
        name: 'languages_update',
        title: 'Update a language',
        description:
          "Changes a language's names, description, script or direction. Only the fields given change; an empty display name is ignored. The code and the status cannot be changed here (use languages_change_status for the status).",
        inputSchema: updateLanguageInput,
        outputSchema: languageOutputSchema,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        requires: 'edit',
        handler: (ctx, { code, ...input }) => {
          touch(ctx, code);
          return service.update(code, input);
        },
      }),
      // Every move of the machine is open to AI clients (CLT-156): no blocked targets.
      changeStatusTool({
        domain: 'languages',
        noun: 'language',
        machine: languageStatus,
        id: languageCodeInput,
        changeStatus: ({ code }, to) => service.changeStatus(code, to),
        output: languageOutputSchema,
        description: `Moves a language to another status. ${RETIRING}`,
        subject: { field: 'languageCode', of: ({ code }) => code },
      }),
      defineTool({
        name: 'languages_seed_from_template',
        title: 'Seed a language from the template',
        description:
          'Copies the English template words and sentences into a language that is in setup (draft); graphemes, phonemes and syllables are never copied. Texts the language already has are skipped, so calling it again is safe. Returns how many words and sentences this call created. A language that is not a draft is refused (CONFLICT).',
        inputSchema: languageCodeInput,
        outputSchema: seededSchema,
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
        requires: 'edit',
        handler: (ctx, { code }) => {
          touch(ctx, code);
          return service.seedFromTemplate(code);
        },
      }),
      defineTool({
        name: 'languages_delete',
        title: 'Delete a language',
        description:
          'Permanently deletes a language that has no content: no games, graphemes, phonemes, words, library assets, library snapshots (never deleted; a Publish takes one of each language whose games use its library, so such a language can only be retired), recordings (kept after their word or letter is deleted) or app contents. A language in use cannot be deleted (CONFLICT): retire it instead with languages_change_status.',
        inputSchema: languageCodeInput,
        outputSchema: z.object({ deleted: z.literal(true), code: z.string() }),
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
        requires: 'edit',
        handler: async (ctx, { code }) => {
          touch(ctx, code);
          const { reviewerIds, groupIds } = await service.remove(code);
          ctx.touched(reviewerIds, 'reviewerId');
          ctx.touched(groupIds, 'groupId');
          return { deleted: true as const, code };
        },
      }),
    ],
  };
}
