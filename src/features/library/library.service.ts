import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ReferencedError, ValidationError } from '@/shared/http/errors';
import type { LibraryRepository, SyllableRecord } from './library.repository';
import type { Syllable } from './library.types';
import type { CreateSyllableInput, UpdateSyllableInput } from './library.validation';

export interface LibraryServiceDeps {
  repository: LibraryRepository;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  now?: () => Date;
  generateId?: () => string;
}

export interface SyllablesService {
  list: (languageCode: string) => Promise<Syllable[]>;
  get: (id: string) => Promise<Syllable>;
  create: (input: CreateSyllableInput) => Promise<Syllable>;
  update: (id: string, input: UpdateSyllableInput) => Promise<Syllable>;
  /** Returns what was deleted, so stored files can be removed. */
  delete: (id: string) => Promise<SyllableRecord>;
}

const invalid = (path: string, message: string): ValidationError => new ValidationError(message, [{ path: [path], message }]);
const notFound = (id: string): NotFoundError => new NotFoundError(`Syllable "${id}" not found`);

/** Syllable rules (spec 019): unique text per language, key from the registry, referenced syllables stay. */
export function createSyllablesService({ repository, languageExists, now = () => new Date(), generateId = randomUUID }: LibraryServiceDeps): SyllablesService {
  /** The stable key lives on the registry row, written in the same transaction as the syllable. */
  const present = async (row: SyllableRecord): Promise<Syllable> => {
    const asset = await repository.findAsset(row.id);
    if (!asset) throw new Error(`Syllable ${row.id} has no registry row; reset and re-seed the database`);
    return {
      id: row.id,
      key: asset.key,
      languageCode: row.languageCode,
      text: row.text,
      hasAudio: row.audioKey !== null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  };
  const require = async (id: string): Promise<SyllableRecord> => {
    const row = await repository.syllables.find(id);
    if (!row) throw notFound(id);
    return row;
  };

  return {
    list: async (languageCode) => Promise.all((await repository.syllables.list(languageCode)).map(present)),

    get: async (id) => present(await require(id)),

    create: async (input) => {
      if (!(await languageExists(input.languageCode))) throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      const at = now();
      const row = await repository.syllables.insert({
        id: generateId(),
        languageCode: input.languageCode,
        text: input.text,
        audioKey: null,
        audioType: null,
        audioFingerprint: null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`Syllable "${input.text}" already exists in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      return present(row);
    },

    update: async (id, input) => {
      const row = await repository.syllables.update(id, input.text === undefined ? {} : { text: input.text, updatedAt: now() });
      if (row === 'not-found') throw notFound(id);
      if (row === 'taken') throw new ConflictError(`Syllable "${input.text ?? ''}" already exists in this language`);
      return present(row);
    },

    delete: async (id) => {
      const outcome = await repository.syllables.delete(id);
      if (outcome === 'not-found') throw notFound(id);
      if ('referenced' in outcome) throw new ReferencedError('This syllable', outcome.referenced);
      return outcome;
    },
  };
}
