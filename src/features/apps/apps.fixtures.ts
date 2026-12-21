import { checkDefinition } from './apps.compile';
import { mirrorSchemaOf } from './apps.mirror';
import { definitionSchema, type Definition } from './apps.definition';
import type {
  AppContentRecord,
  AppContentVersionRecord,
  AppRecord,
  AppSchemaActivationRecord,
  AppSchemaVersionRecord,
  AppsSeed,
} from './apps.repository';
// Exact copy (LF bytes) of ftm-cms/content-schema.json at commit 702627c9 (x-schema-version 2.1.0, no $id, x-cms-source annotations).
import ftmContentSchema from './fixtures/ftm-content-schema.json';
// The import of ftm-content-schema.json (spec 017, contract §2.12): the seeded version 1 of Feed The Monster.
import ftmDefinition from './fixtures/ftm-definition.json';
// FeedTheMonsterJS/lang/english/ftm_english.json: every top-level field, only Levels[0..2], strings unchanged.
import ftmEnglishStarter from './fixtures/ftm-english-starter.json';

/** The seeded Feed The Monster app and its English starter content (fixed, readable UUIDs). */
export const FTM_APP_ID = '40000000-0000-4000-8000-000000000001';
export const FTM_ENGLISH_STARTER_ID = '50000000-0000-4000-8000-000000000001';
export const FTM_SCHEMA_VERSION = '2.1.0';
/** Its schema version 1 (the legacy import of the 2.1.0 schema) and that version's activation. */
export const FTM_SCHEMA_V1_ID = '60000000-0000-4000-8000-000000000001';
export const FTM_ACTIVATION_V1_ID = '61000000-0000-4000-8000-000000000001';
/** The English starter's content version for revision 1 (no references). */
export const FTM_ENGLISH_STARTER_V1_ID = '70000000-0000-4000-8000-000000000001';
/** The seeded game URL: ftm-cms's local dev server (ports 5720–5729; 8080 and 4200 are not used). */
export const FTM_APP_URL = 'http://localhost:5720/';
/** Who saved and activated the legacy import (spec 017, FR-016). */
export const SYSTEM_USER = 'system';

const SEEDED_AT = '2026-10-13T00:00:00.000Z';
const SEEDED_BY = 'admin@curiouslearning.org';

/** Fresh copies of the seeded documents. */
export const ftmSchemaFixture = (): Record<string, unknown> => structuredClone(ftmContentSchema);
export const ftmEnglishStarterFixture = (): Record<string, unknown> =>
  structuredClone(ftmEnglishStarter);
/** The FTM 2.1.0 definition (a fresh, parsed copy). */
export const ftmDefinitionFixture = (): Definition => definitionSchema.parse(structuredClone(ftmDefinition));

/** Version 1 of the seeded FTM app: the legacy import of its 2.1.0 schema, compiled with its warnings. */
export const ftmSchemaVersionFixture = (): AppSchemaVersionRecord => {
  const definition = ftmDefinitionFixture();
  const check = checkDefinition(definition);
  if (!check.ok || !check.compiled || !check.publicSchema) throw new Error('The FTM definition fixture does not compile');
  return {
    id: FTM_SCHEMA_V1_ID,
    appId: FTM_APP_ID,
    revision: 1,
    schemaVersion: FTM_SCHEMA_VERSION,
    definition,
    compiled: check.compiled,
    publicSchema: check.publicSchema,
    warnings: check.warnings,
    versionSuggestion: check.versionSuggestion,
    source: 'legacy',
    sourceUrl: null,
    createdAt: new Date(SEEDED_AT),
    createdBy: SYSTEM_USER,
  };
};

/**
 * Mock seed data and `db:seed`: the FTM app (http://localhost:5720/) with its schema version 1 (active) and one
 * English content, which has a content version for revision 1 (served; no references) and is synced.
 */
export const appsFixtures = (): AppsSeed => {
  const version = ftmSchemaVersionFixture();
  const app: AppRecord = {
    id: FTM_APP_ID,
    name: 'Feed The Monster',
    url: FTM_APP_URL,
    // The mirror of the active version's compiled authoring schema (spec 017, FR-017).
    schema: mirrorSchemaOf(version.compiled),
    schemaVersion: FTM_SCHEMA_VERSION,
    // A copy of the schema file, not fetched from the app.
    schemaFetchedAt: null,
    activeSchemaId: FTM_SCHEMA_V1_ID,
    // Not linked to an engine (spec 040): like every existing app, an admin links it; a seeded database then still rolls
    // back without --allow-data-loss.
    engineSlug: null,
    createdAt: new Date(SEEDED_AT),
    updatedAt: new Date(SEEDED_AT),
    createdBy: SEEDED_BY,
  };
  const activation: AppSchemaActivationRecord = {
    id: FTM_ACTIVATION_V1_ID,
    appId: FTM_APP_ID,
    schemaId: FTM_SCHEMA_V1_ID,
    revision: 1,
    previousSchemaId: null,
    activatedAt: new Date(SEEDED_AT),
    activatedBy: SYSTEM_USER,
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
    syncedAt: new Date(SEEDED_AT),
  };
  const contentVersion: AppContentVersionRecord = {
    id: FTM_ENGLISH_STARTER_V1_ID,
    contentId: FTM_ENGLISH_STARTER_ID,
    appId: FTM_APP_ID,
    schemaId: FTM_SCHEMA_V1_ID,
    schemaVersion: FTM_SCHEMA_VERSION,
    data: ftmEnglishStarterFixture(),
    resolved: null,
    hasReferences: false,
    source: 'adopted',
    basedOnVersionId: null,
    createdAt: new Date(SEEDED_AT),
    createdBy: SEEDED_BY,
    draftStatus: null,
    reviewedBy: null,
    reviewedAt: null,
  };
  return {
    apps: [app],
    contents: [content],
    schemaVersions: [version],
    activations: [activation],
    contentVersions: [contentVersion],
    references: [],
  };
};
