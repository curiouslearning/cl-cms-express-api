import { languagesFixtures } from './languages.fixtures';
import { byCode, type DeletedLanguage, type LanguageRecord, type LanguagesRepository } from './languages.repository';

/** In-memory languages repository over a private copy of the seed. */
export interface MockLanguagesOptions {
  /** Rows of other features that refer to a language (wired in src/shared/data/repositories.ts). */
  countReferences?: (code: string) => Promise<number>;
  /** Serialises work per language with the mocks that refer to languages (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
  /** Removes rows that exist only for the language once nothing refers to it (the library's registry rows); answers whom it was taken from. */
  deleteDependents?: (code: string) => Promise<DeletedLanguage>;
}

export function createMockLanguagesRepository(
  seed: LanguageRecord[] = languagesFixtures(),
  { countReferences = () => Promise.resolve(0), lockLanguage = (_code, run) => run(), deleteDependents = () => Promise.resolve({ reviewerIds: [], groupIds: [] }) }: MockLanguagesOptions = {},
): LanguagesRepository {
  const rows = new Map(structuredClone(seed).map((row) => [row.code, row]));

  return {
    findAll: () =>
      Promise.resolve(structuredClone([...rows.values()]).sort(byCode)),

    findByCode: (code) => Promise.resolve(structuredClone(rows.get(code))),

    insert: (row) => {
      if (rows.has(row.code)) return Promise.resolve(undefined);
      rows.set(row.code, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    update: (code, patch) => {
      const row = rows.get(code);
      if (row) Object.assign(row, patch);
      return Promise.resolve(structuredClone(row));
    },

    setStatus: (code, expected, next) => {
      const row = rows.get(code);
      if (!row) return Promise.resolve(undefined);
      if (row.status !== expected) return Promise.resolve('stale');
      row.status = next;
      return Promise.resolve(structuredClone(row));
    },

    deleteByCode: (code) =>
      lockLanguage(code, async () => {
        if (!rows.has(code)) return false;
        if ((await countReferences(code)) > 0) return 'in-use';
        rows.delete(code);
        return deleteDependents(code);
      }),
  };
}
