// Jest global setup for `npm run test:db`. Loaded without moduleNameMapper, so every import here is relative and
// alias-free.
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { assertLocalDatabaseUrl } from '../../src/shared/db/local';
import { runMigrations } from '../../src/shared/db/migrate';
import { loadEnvFile } from '../../src/shared/runtime/env-file';
import { TEST_DATABASE_ENV, TEST_DATABASE_PREFIX } from './database-env';

/** Creates and migrates a throwaway database next to the one DATABASE_URL names, for this run only. */
export default async function globalSetup(): Promise<void> {
  loadEnvFile(process.env['ENV_FILE'] ?? '.env');
  const adminUrl = process.env['DATABASE_URL'];
  if (!adminUrl) {
    throw new Error(
      'npm run test:db needs DATABASE_URL (environment or .env) pointing at the local cms database, ' +
        'e.g. postgres://cms:cms@localhost:5432/cms (see env.README.md)',
    );
  }
  assertLocalDatabaseUrl(adminUrl, 'npm run test:db');
  const name = `${TEST_DATABASE_PREFIX}${randomBytes(6).toString('hex')}`;
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await drizzle({ client }).execute(sql`create database ${sql.identifier(name)}`);
  } finally {
    await client.end();
  }
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const testClient = new pg.Client({ connectionString: url.toString() });
  await testClient.connect();
  try {
    await runMigrations(drizzle({ client: testClient }));
  } finally {
    await testClient.end();
  }
  process.env[TEST_DATABASE_ENV] = url.toString();
}
