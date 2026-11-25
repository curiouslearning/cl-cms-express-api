import { randomUUID } from 'node:crypto';
import { ConflictError, DuplicateError, NotFoundError, ReferencedError, ValidationError } from '@/shared/http/errors';
import type { LibraryRepository, SentenceRecord, SyllableRecord, TextAssetPatch, TextAssetRepository } from './library.repository';
import type { Sentence, Syllable } from './library.types';
import type { CreateSentenceInput, CreateSyllableInput, UpdateSentenceInput, UpdateSyllableInput } from './library.validation';

export interface LibraryServiceDeps {
  repository: LibraryRepository;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  now?: () => Date;
  generateId?: () => string;
}

/** The service of a text asset (syllable, sentence): `V` its view, `C` and `U` its create and update inputs. */
export interface TextAssetService<V, C, U, R> {
  list: (languageCode: string) => Promise<V[]>;
  get: (id: string) => Promise<V>;
  create: (input: C) => Promise<V>;
  update: (id: string, input: U) => Promise<V>;
  /** Returns what was deleted, so stored files can be removed. */
  delete: (id: string) => Promise<R>;
}

export type SyllablesService = TextAssetService<Syllable, CreateSyllableInput, UpdateSyllableInput, SyllableRecord>;
export type SentencesService = TextAssetService<Sentence, CreateSentenceInput, UpdateSentenceInput, SentenceRecord>;

const invalid = (path: string, message: string): ValidationError => new ValidationError(message, [{ path: [path], message }]);

interface Spec<R extends { id: string; languageCode: string; text: string }, V, C extends { languageCode: string; text: string }, U extends { text?: string | undefined }> {
  /** `Syllable`, `Sentence`: for messages. */
  label: string;
  store: (repository: LibraryRepository) => TextAssetRepository<R>;
  newRow: (input: C, id: string, at: Date) => R;
  patchOf: (input: U, at: Date) => TextAssetPatch<R>;
  view: (row: R, key: string, base: Syllable) => V;
}

/** Text asset rules (spec 019): unique text per language, key from the registry, referenced assets stay. */
function createTextAssetService<R extends { id: string; languageCode: string; text: string; audioKey: string | null; createdAt: Date; updatedAt: Date }, V, C extends { languageCode: string; text: string }, U extends { text?: string | undefined }>(
  spec: Spec<R, V, C, U>,
  { repository, languageExists, now = () => new Date(), generateId = randomUUID }: LibraryServiceDeps,
): TextAssetService<V, C, U, R> {
  const store = spec.store(repository);
  const notFound = (id: string): NotFoundError => new NotFoundError(`${spec.label} "${id}" not found`);

  /** The stable key lives on the registry row, written in the same transaction as the asset. */
  const present = async (row: R): Promise<V> => {
    const asset = await repository.findAsset(row.id);
    if (!asset) throw new Error(`${spec.label} ${row.id} has no registry row; reset and re-seed the database`);
    return spec.view(
      row,
      asset.key,
      {
        id: row.id,
        key: asset.key,
        languageCode: row.languageCode,
        text: row.text,
        hasAudio: row.audioKey !== null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    );
  };
  const requireRow = async (id: string): Promise<R> => {
    const row = await store.find(id);
    if (!row) throw notFound(id);
    return row;
  };

  return {
    list: async (languageCode) => Promise.all((await store.list(languageCode)).map(present)),

    get: async (id) => present(await requireRow(id)),

    create: async (input) => {
      if (!(await languageExists(input.languageCode))) throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      const row = await store.insert(spec.newRow(input, generateId(), now()));
      if (row === 'taken') throw new DuplicateError(`${spec.label} "${input.text}" already exists in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      return present(row);
    },

    update: async (id, input) => {
      const row = await store.update(id, spec.patchOf(input, now()));
      if (row === 'not-found') throw notFound(id);
      if (row === 'taken') throw new ConflictError(`${spec.label} "${input.text ?? ''}" already exists in this language`);
      return present(row);
    },

    delete: async (id) => {
      const outcome = await store.delete(id);
      if (outcome === 'not-found') throw notFound(id);
      if ('referenced' in outcome) throw new ReferencedError(`This ${spec.label.toLowerCase()}`, outcome.referenced);
      return outcome;
    },
  };
}

export const createSyllablesService = (deps: LibraryServiceDeps): SyllablesService =>
  createTextAssetService<SyllableRecord, Syllable, CreateSyllableInput, UpdateSyllableInput>(
    {
      label: 'Syllable',
      store: (repository) => repository.syllables,
      newRow: (input, id, at) => ({
        id,
        languageCode: input.languageCode,
        text: input.text,
        audioKey: null,
        audioType: null,
        audioFingerprint: null,
        audioBytes: null,
        createdAt: at,
        updatedAt: at,
      }),
      patchOf: (input, at) => (input.text === undefined ? {} : { text: input.text, updatedAt: at }),
      view: (_row, _key, base) => base,
    },
    deps,
  );

export const createSentencesService = (deps: LibraryServiceDeps): SentencesService =>
  createTextAssetService<SentenceRecord, Sentence, CreateSentenceInput, UpdateSentenceInput>(
    {
      label: 'Sentence',
      store: (repository) => repository.sentences,
      newRow: (input, id, at) => ({
        id,
        languageCode: input.languageCode,
        text: input.text,
        gloss: input.gloss ?? null,
        audioKey: null,
        audioType: null,
        audioFingerprint: null,
        audioBytes: null,
        createdAt: at,
        updatedAt: at,
      }),
      patchOf: (input, at) => {
        const patch: TextAssetPatch<SentenceRecord> = {};
        if (input.text !== undefined) patch.text = input.text;
        if (input.gloss !== undefined) patch.gloss = input.gloss;
        return Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: at };
      },
      view: (row, _key, base) => ({ ...base, gloss: row.gloss }),
    },
    deps,
  );
