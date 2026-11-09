import type { languagesTable } from './languages.schema';
import type { LanguageStatus } from './languages.status';

/** A stored language: the table row (constitution II). */
export type LanguageRecord = typeof languagesTable.$inferSelect;

export type LanguagePatch = Partial<Pick<LanguageRecord, 'displayName' | 'displayNameNative' | 'description' | 'script' | 'direction'>>;

/** List order shared by every implementation (locale-aware, like the mock always sorted). */
export const byCode = (a: LanguageRecord, b: LanguageRecord): number => a.code.localeCompare(b.code);

/**
 * Data-access port for languages. Implementations: `languages.repository.mock.ts` and
 * `languages.repository.postgres.ts`; both pass `__tests__/languages.repository.feature`.
 */
export interface LanguagesRepository {
  /** By code. */
  findAll: () => Promise<LanguageRecord[]>;
  findByCode: (code: string) => Promise<LanguageRecord | undefined>;
  /** Returns undefined when the code is already taken. */
  insert: (row: LanguageRecord) => Promise<LanguageRecord | undefined>;
  /** An empty patch returns the language unchanged; undefined when the code is unknown. */
  update: (code: string, patch: LanguagePatch) => Promise<LanguageRecord | undefined>;
  /**
   * Compare-and-set of the status: the row, `'stale'` when the stored status is no longer `expected` (someone else
   * moved it), undefined when the code is unknown.
   */
  setStatus: (code: string, expected: LanguageStatus, next: LanguageStatus) => Promise<LanguageRecord | 'stale' | undefined>;
  /**
   * False when the code is unknown; `in-use` when rows of another feature refer to the language (counted inside the
   * delete, atomically with it; spec 009).
   */
  deleteByCode: (code: string) => Promise<boolean | 'in-use'>;
}
