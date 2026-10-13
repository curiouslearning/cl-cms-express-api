/**
 * Alias-free constants shared by the `test:db` global setup (which Jest loads without `moduleNameMapper`) and the
 * test-side helpers in `database.ts`.
 */

/** Set by the global setup to the URL of the throwaway database every `test:db` worker uses. */
export const TEST_DATABASE_ENV = 'CMS_TEST_DATABASE_URL';

/** Name prefix of throwaway databases, so a leftover one is easy to recognise and drop. */
export const TEST_DATABASE_PREFIX = 'cms_test_';
