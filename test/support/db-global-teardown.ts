// Jest global teardown for `npm run test:db`: drops the throwaway database. Alias-free, like the setup.
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { TEST_DATABASE_ENV, TEST_DATABASE_PREFIX } from './database-env';

export default async function globalTeardown(): Promise<void> {
  const testUrl = process.env[TEST_DATABASE_ENV];
  const adminUrl = process.env['DATABASE_URL'];
  if (!testUrl || !adminUrl) return;
  const name = new URL(testUrl).pathname.slice(1);
  if (!name.startsWith(TEST_DATABASE_PREFIX)) throw new Error(`Refusing to drop ${name}: not a throwaway test database`);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await drizzle({ client }).execute(sql`drop database if exists ${sql.identifier(name)} with (force)`);
  } finally {
    await client.end();
  }
}
