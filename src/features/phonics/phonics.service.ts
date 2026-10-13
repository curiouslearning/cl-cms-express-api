import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/http/errors';
import type { PhonemePatch, PhonemeRecord, PhonicsRepository } from './phonics.repository';
import type { Phoneme } from './phonics.types';
import type { CreatePhonemeInput, UpdatePhonemeInput } from './phonics.validation';

export interface PhonicsServiceDeps {
  repository: PhonicsRepository;
  /** Supplied by the languages feature (wired in app.ts). */
  languageExists: (code: string) => Promise<boolean>;
  now?: () => Date;
  generateId?: () => string;
}

export interface PhonicsService {
  listPhonemes: (languageCode: string) => Promise<Phoneme[]>;
  createPhoneme: (input: CreatePhonemeInput) => Promise<Phoneme>;
  updatePhoneme: (id: string, input: UpdatePhonemeInput) => Promise<Phoneme>;
  deletePhoneme: (id: string) => Promise<void>;
  /** Graphemes + phonemes + words of a language (the language delete guard). */
  countForLanguage: (languageCode: string) => Promise<number>;
}

export const toPhoneme = (row: PhonemeRecord): Phoneme => ({
  id: row.id,
  languageCode: row.languageCode,
  label: row.label,
  ipa: row.ipa,
});

/** A 400 `VALIDATION_ERROR` naming the offending body field. */
export const invalid = (path: (string | number)[], message: string): ValidationError =>
  new ValidationError(message, [{ path, message }]);

export function createPhonicsService({
  repository,
  languageExists,
  now = () => new Date(),
  generateId = randomUUID,
}: PhonicsServiceDeps): PhonicsService {
  const requireLanguage = async (code: string): Promise<void> => {
    if (!(await languageExists(code))) throw invalid(['languageCode'], `Unknown language "${code}"`);
  };

  return {
    listPhonemes: async (languageCode) => (await repository.listPhonemes(languageCode)).map(toPhoneme),

    createPhoneme: async (input) => {
      await requireLanguage(input.languageCode);
      const at = now();
      const row = await repository.insertPhoneme({
        id: generateId(),
        languageCode: input.languageCode,
        label: input.label,
        ipa: input.ipa ?? null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`Phoneme "${input.label}" already exists in "${input.languageCode}"`);
      return toPhoneme(row);
    },

    updatePhoneme: async (id, input) => {
      const patch: PhonemePatch = {};
      if (input.label !== undefined) patch.label = input.label;
      if (input.ipa !== undefined) patch.ipa = input.ipa;
      const row = await repository.updatePhoneme(id, Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: now() });
      if (row === 'not-found') throw new NotFoundError(`Phoneme "${id}" not found`);
      if (row === 'taken') throw new ConflictError(`Phoneme "${input.label ?? ''}" already exists in this language`);
      return toPhoneme(row);
    },

    deletePhoneme: async (id) => {
      const outcome = await repository.deletePhoneme(id);
      if (outcome === 'not-found') throw new NotFoundError(`Phoneme "${id}" not found`);
      if (outcome === 'in-use') throw new ConflictError('This phoneme is used by a sound; remove the sound first');
    },

    countForLanguage: (languageCode) => repository.countByLanguage(languageCode),
  };
}
