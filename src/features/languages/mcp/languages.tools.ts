import { z } from 'zod';
import { defineTool, type ToolModule } from '@/features/mcp';
import { createLanguagesService, type LanguagesServiceDeps } from '../languages.service';

const languageSchema = z.object({
  code: z.string(),
  tagId: z.string(),
  displayName: z.string(),
  displayNameNative: z.string(),
  languageInEnglishName: z.string(),
  description: z.string(),
  createdAt: z.string(),
  gamesInProduction: z.number(),
  gamesInDevelopment: z.number(),
});

/** The languages tools (spec 021 D6): `languages_list` now; the language library's CLT-156 extends this module. */
export function languagesTools(deps: LanguagesServiceDeps): ToolModule {
  const service = createLanguagesService(deps);
  return {
    tools: [
      defineTool({
        name: 'languages_list',
        title: 'List languages',
        description:
          'Every content language, with its code (the value every other tool takes as "language"), names and how many games use it. Call this first when you do not know the language code.',
        inputSchema: z.object({}).strict(),
        outputSchema: z.object({ languages: z.array(languageSchema) }),
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
        requires: 'read',
        handler: async () => ({ languages: await service.list() }),
      }),
    ],
  };
}
