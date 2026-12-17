import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { resetTestDatabase, testDatabase, testDatabaseUrl } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { startCms } from '@/app';
import { createRepositories } from '@/shared/data/repositories';
import { createDatabase, type DatabaseHandle } from '../client';
import { describeDatabaseError } from '../startup';

const EMPTY_SCHEMA = 'startup_no_tables';

const steps: StepDefinitions = ({ given, when, then }) => {
  let client: DatabaseHandle | undefined;
  let url = '';
  let explanation: string | undefined;

  afterEach(async () => {
    await client?.close();
    client = undefined;
  });

  const open = (target: string): void => {
    url = target;
    client = createDatabase({ url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: 2_000 });
  };

  given('a database client whose tables have not been created', async () => {
    await testDatabase().db.execute(sql`create schema if not exists ${sql.identifier(EMPTY_SCHEMA)}`);
    // Unqualified table names resolve in this empty schema only: the database looks unmigrated.
    const target = new URL(testDatabaseUrl());
    target.searchParams.set('options', `-c search_path=${EMPTY_SCHEMA}`);
    open(target.toString());
  });

  given('a database client for a port where nothing listens', () => {
    open('postgres://cms:cms@127.0.0.1:1/cms');
  });

  given('a database client for the seeded test database', async () => {
    await resetTestDatabase();
    open(testDatabaseUrl());
  });

  when('the CMS starts on Postgres repositories', async () => {
    explanation = undefined;
    if (!client) throw new Error('No client');
    try {
      await startCms({ repositories: createRepositories('postgres', { db: client.db }) });
    } catch (error: unknown) {
      explanation = describeDatabaseError(error, url);
    }
  });

  then(/^the start-up should fail with an explanation containing "(.*)"$/, (text: string) => {
    expect(explanation).toContain(text);
  });

  then('the start-up should succeed', () => {
    expect(explanation).toBeUndefined();
  });

  then(/^every language should have one language manifest, made by "(.*)" at version (\d+)$/, async (by: string, version: string) => {
    expect(explanation).toBeUndefined();
    if (!client) throw new Error('No client');
    const repositories = createRepositories('postgres', { db: client.db });
    const languages = await repositories.languages.findAll();
    const manifests = await repositories.gameManifests.findAll({ purpose: 'language' });
    expect(languages.length).toBeGreaterThan(0);
    expect(manifests.map((row) => row.langCode).sort()).toEqual(languages.map((row) => row.code).sort());
    expect(new Set(manifests.map((row) => `${row.createdBy}:${String(row.version)}`))).toEqual(new Set([`${by}:${version}`]));
    expect((await repositories.gameManifests.findEntries(manifests.map((row) => row.id))).length).toBeGreaterThan(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'startup.db.feature'))], [steps]);
