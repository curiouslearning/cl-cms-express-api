import { languageAppOverridesFixtures } from './language-apps.fixtures';
import {
  byLanguageThenAppKey,
  type LanguageAppOverrideRecord,
  type LanguageAppOverridesRepository,
} from './language-apps.repository';

const keyOf = (row: Pick<LanguageAppOverrideRecord, 'langCode' | 'appKey'>): string => `${row.langCode}|${row.appKey}`;

/** In-memory overrides over a private copy of the seed; a duplicate (language, app key) keeps the first row. */
export function createMockLanguageAppOverridesRepository(
  seed: LanguageAppOverrideRecord[] = languageAppOverridesFixtures(),
): LanguageAppOverridesRepository {
  const rows = new Map<string, LanguageAppOverrideRecord>();
  for (const row of seed) if (!rows.has(keyOf(row))) rows.set(keyOf(row), structuredClone(row));

  return {
    findByLanguages: (langCodes) => {
      const wanted = langCodes === undefined ? undefined : new Set(langCodes);
      return Promise.resolve(
        [...rows.values()]
          .filter((row) => wanted === undefined || wanted.has(row.langCode))
          .map((row) => structuredClone(row))
          .sort(byLanguageThenAppKey),
      );
    },

    deleteByLanguage: (langCode) => {
      let deleted = 0;
      for (const [key, row] of rows) {
        if (row.langCode === langCode) {
          rows.delete(key);
          deleted += 1;
        }
      }
      return Promise.resolve(deleted);
    },
  };
}
