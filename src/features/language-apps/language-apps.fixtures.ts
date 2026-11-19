import type { LanguageAppOverrideRecord } from './language-apps.repository';

const at = new Date('2026-11-19T10:00:00.000Z');

/**
 * Mock-only seed (spec 029 research R13): not loaded into Postgres by `db:seed`, so a seeded database has no override
 * rows (real rows come from the Apps tab, T12). `es`/`crwp:old-book` is an orphan: no `es` pack for that book.
 */
export const languageAppOverridesFixtures = (): LanguageAppOverrideRecord[] => [
  { langCode: 'en', appKey: 'crwp:the-cat', state: 'on', title: null, sortOrder: 2, updatedBy: 'editor@curiouslearning.org', updatedAt: at },
  { langCode: 'en', appKey: 'ftm', state: 'on', title: 'Feed The Monster (English)', sortOrder: 1, updatedBy: 'editor@curiouslearning.org', updatedAt: at },
  { langCode: 'haitian-creole', appKey: 'ftm', state: 'off', title: null, sortOrder: null, updatedBy: 'editor@curiouslearning.org', updatedAt: at },
  { langCode: 'es', appKey: 'crwp:old-book', state: 'removed', title: null, sortOrder: null, updatedBy: 'admin@curiouslearning.org', updatedAt: at },
];
