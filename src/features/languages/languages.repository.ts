import { compareText } from '@/shared/data/collation';
import type { languagesTable } from './languages.schema';
import type { LanguageStatus } from './languages.status';

/** A stored language: the table row (constitution II). */
export type LanguageRecord = typeof languagesTable.$inferSelect;

export type LanguagePatch = Partial<Pick<LanguageRecord, 'displayName' | 'displayNameNative' | 'description' | 'script' | 'direction'>>;

/** List order shared by every implementation: the root collation, never the host's locale (spec 068). */
export const byCode = (a: LanguageRecord, b: LanguageRecord): number => compareText(a.code, b.code);

/**
 * Data-access port for languages. Implementations: `languages.repository.mock.ts` and
 * `languages.repository.postgres.ts`; both pass `__tests__/languages.repository.feature`.
 */
/** What a deleted language was taken from: the user ids of the reviewers who covered it (Git Issue #178) and the ids of the groups that listed a manifest of it (Git Issue #65). */
export interface DeletedLanguage {
  reviewerIds: string[];
  groupIds: string[];
}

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
   * delete, atomically with it; spec 009). Otherwise it is deleted, and the answer says whom it was taken from.
   */
  deleteByCode: (code: string) => Promise<DeletedLanguage | false | 'in-use'>;
}
