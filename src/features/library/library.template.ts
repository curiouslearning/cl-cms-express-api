import { DuplicateError } from '@/shared/http/errors';
import type { SentencesService } from './library.service';

/** A sentence as the template workflow reads it. */
export interface TemplateSentence {
  text: string;
}

/**
 * The sentences port of the "seed a language from a template" workflow (spec 020, wired in src/app.ts). It adds no rule
 * of its own: `create` is the ordinary sentence create (`SentencesService.create`), so the sentence and its registry
 * row are written by the same rules and in the same transaction as any sentence an editor adds.
 */
export interface TemplateSentences {
  /** Every sentence of a language. */
  list: (languageCode: string) => Promise<TemplateSentence[]>;
  /**
   * Creates a sentence with no audio. `'taken'` when the text already exists in the language (nothing written); every
   * other failure is thrown.
   */
  create: (sentence: { languageCode: string; text: string; gloss: string }) => Promise<'created' | 'taken'>;
}

export function createTemplateSentences(service: SentencesService): TemplateSentences {
  return {
    list: async (languageCode) => (await service.list(languageCode)).map((sentence) => ({ text: sentence.text })),
    create: async ({ languageCode, text, gloss }) => {
      try {
        await service.create({ languageCode, text, gloss });
        return 'created';
      } catch (error) {
        if (error instanceof DuplicateError) return 'taken';
        throw error;
      }
    },
  };
}
