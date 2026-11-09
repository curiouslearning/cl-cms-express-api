import { DuplicateError } from '@/shared/http/errors';
import type { PhonicsRepository } from './phonics.repository';
import type { PhonicsService } from './phonics.service';

/** A word as the template workflow reads it. */
export interface TemplateWord {
  text: string;
  tags: string[];
}

/**
 * The words port of the "seed a language from a template" workflow (spec 020, wired in src/app.ts). It adds no rule of
 * its own: `create` is the ordinary word create (`PhonicsService.createWord`), so the word and its library registry row
 * are written by the same rules and in the same transaction as any word an editor adds.
 */
export interface TemplateWords {
  /** Every word of a language, with its tags. */
  list: (languageCode: string) => Promise<TemplateWord[]>;
  /**
   * Creates a word with no segments and no audio. `'taken'` when the text already exists in the language (nothing
   * written); every other failure is thrown.
   */
  create: (word: { languageCode: string; text: string; gloss: string; tags: string[] }) => Promise<'created' | 'taken'>;
}

export function createTemplateWords(repository: PhonicsRepository, service: PhonicsService): TemplateWords {
  return {
    list: async (languageCode) => (await repository.listWords(languageCode)).map((word) => ({ text: word.text, tags: word.tags ?? [] })),
    create: async ({ languageCode, text, gloss, tags }) => {
      try {
        await service.createWord({ languageCode, text, segments: [], gloss, tags }, '');
        return 'created';
      } catch (error) {
        if (error instanceof DuplicateError) return 'taken';
        throw error;
      }
    },
  };
}
