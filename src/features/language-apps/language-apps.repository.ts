import type { languageAppOverridesTable } from './language-apps.schema';

/** A stored override: the table row (constitution II). */
export type LanguageAppOverrideRecord = typeof languageAppOverridesTable.$inferSelect;

/** Order shared by every implementation: by language code, then app key (plain string order). */
export const byLanguageThenAppKey = (a: LanguageAppOverrideRecord, b: LanguageAppOverrideRecord): number => {
  if (a.langCode !== b.langCode) return a.langCode < b.langCode ? -1 : 1;
  if (a.appKey !== b.appKey) return a.appKey < b.appKey ? -1 : 1;
  return 0;
};

/**
 * The language app overrides (spec 029; the writes are spec 035, CLT-213). Implementations:
 * `language-apps.repository.mock.ts` and `language-apps.repository.postgres.ts`; both pass
 * `__tests__/language-apps.repository.feature`.
 */
export interface LanguageAppOverridesRepository {
  /** The rows of the given languages (every language when omitted; none for `[]`), by language then app key. */
  findByLanguages: (langCodes?: readonly string[]) => Promise<LanguageAppOverrideRecord[]>;
  /** The row of one app in one language. */
  find: (langCode: string, appKey: string) => Promise<LanguageAppOverrideRecord | undefined>;
  /** Inserts the row, or replaces the row of the same language and app key. */
  put: (row: LanguageAppOverrideRecord) => Promise<void>;
  /** Deletes one row; whether there was one. */
  remove: (langCode: string, appKey: string) => Promise<boolean>;
  /** `put` for every row, atomically: when one cannot be stored, none is. */
  putMany: (rows: readonly LanguageAppOverrideRecord[]) => Promise<void>;
  /** Deletes a language's rows (when the language is deleted); how many were deleted. */
  deleteByLanguage: (langCode: string) => Promise<number>;
}
