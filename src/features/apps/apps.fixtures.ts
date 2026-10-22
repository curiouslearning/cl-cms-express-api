import type { AppContentRecord, AppRecord, AppsSeed } from './apps.repository';
// Exact copy (LF bytes) of ftm-cms/content-schema.json at commit 702627c9 (x-schema-version 2.1.0, no $id, x-cms-source annotations).
import ftmContentSchema from './fixtures/ftm-content-schema.json';
// FeedTheMonsterJS/lang/english/ftm_english.json: every top-level field, only Levels[0..2], strings unchanged.
import ftmEnglishStarter from './fixtures/ftm-english-starter.json';

/** The seeded Feed The Monster app and its English starter content (fixed, readable UUIDs). */
export const FTM_APP_ID = '40000000-0000-4000-8000-000000000001';
export const FTM_ENGLISH_STARTER_ID = '50000000-0000-4000-8000-000000000001';
export const FTM_SCHEMA_VERSION = '2.1.0';

const SEEDED_AT = '2026-10-13T00:00:00.000Z';
const SEEDED_BY = 'admin@curiouslearning.org';

/** Fresh copies of the seeded documents. */
export const ftmSchemaFixture = (): Record<string, unknown> => structuredClone(ftmContentSchema);
export const ftmEnglishStarterFixture = (): Record<string, unknown> =>
  structuredClone(ftmEnglishStarter);

/** Mock seed data and `db:seed`: the FTM app (http://localhost:8080/) and one English content. */
export const appsFixtures = (): AppsSeed => {
  const app: AppRecord = {
    id: FTM_APP_ID,
    name: 'Feed The Monster',
    url: 'http://localhost:8080/',
    schema: ftmSchemaFixture(),
    schemaVersion: FTM_SCHEMA_VERSION,
    // A copy of the schema file, not fetched from the app.
    schemaFetchedAt: null,
    activeSchemaId: null,
    createdAt: new Date(SEEDED_AT),
    updatedAt: new Date(SEEDED_AT),
    createdBy: SEEDED_BY,
  };
  const content: AppContentRecord = {
    id: FTM_ENGLISH_STARTER_ID,
    appId: FTM_APP_ID,
    name: 'English – starter levels',
    langCode: 'en',
    schemaVersion: FTM_SCHEMA_VERSION,
    data: ftmEnglishStarterFixture(),
    createdAt: new Date(SEEDED_AT),
    updatedAt: new Date(SEEDED_AT),
    createdBy: SEEDED_BY,
    updatedBy: SEEDED_BY,
    syncedAt: null,
  };
  return { apps: [app], contents: [content] };
};
