import { languagesFixtures } from './languages.fixtures';
import { byCode, type LanguageRecord, type LanguagesRepository } from './languages.repository';

/** In-memory languages repository over a private copy of the seed. */
export function createMockLanguagesRepository(
  seed: LanguageRecord[] = languagesFixtures(),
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

    deleteByCode: (code) => Promise.resolve(rows.delete(code)),
  };
}
