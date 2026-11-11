import { z } from 'zod';
import { defineTool, type ToolModule } from '@/features/mcp';
import { createLanguagesService, type LanguagesServiceDeps } from '../languages.service';
import { languageCodeInput, languageOutputSchema, listLanguagesInput } from './languages.tool-schemas';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/** The languages tools (spec 021 D6, spec 022): reads for any token. */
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
    ],
  };
}
