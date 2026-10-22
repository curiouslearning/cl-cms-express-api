/**
 * Alias-free constants shared by the `test:db` global setup (which Jest loads without `moduleNameMapper`) and the
 * test-side helpers in `database.ts`.
 */

/** Set by the global setup to the URL of the throwaway database every `test:db` worker uses. */
export const TEST_DATABASE_ENV = 'CMS_TEST_DATABASE_URL';

/** Name prefix of throwaway databases, so a leftover one is easy to recognise and drop. */
export const TEST_DATABASE_PREFIX = 'cms_test_';

/**
 * Scratch databases of a run are named `<run database>_<hex>_scratch`, so the global teardown can drop every one this
 * run created (also those of a scenario that timed out before its clean-up), and never another run's (spec 016 T013).
 */
export const scratchDatabasePrefix = (runDatabase: string): string => `${runDatabase}_`;
