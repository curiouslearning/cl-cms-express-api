import { languageAppOverridesFixtures } from './language-apps.fixtures';
import { APP_STATES } from './language-apps.types';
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

  /** The table's state check (`language_app_overrides_state_check`), so the mock refuses what Postgres refuses. */
  const checked = (row: LanguageAppOverrideRecord): LanguageAppOverrideRecord => {
    if (!(APP_STATES as readonly string[]).includes(row.state)) throw new Error(`Invalid override state "${row.state}"`);
    return structuredClone(row);
  };

  return {
    find: (langCode, appKey) => {
      const row = rows.get(keyOf({ langCode, appKey }));
      return Promise.resolve(row && structuredClone(row));
    },

    // `then` turns a refused row into a rejected promise.
    put: (row) =>
      Promise.resolve().then(() => {
        rows.set(keyOf(row), checked(row));
      }),

    remove: (langCode, appKey) => Promise.resolve(rows.delete(keyOf({ langCode, appKey }))),

    putMany: (many) =>
      Promise.resolve().then(() => {
        // Check every row before writing any (atomic, like the Postgres transaction).
        const copies = many.map(checked);
        for (const row of copies) rows.set(keyOf(row), row);
      }),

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
