// Jest global teardown for `npm run test:db`: drops the throwaway database and every scratch database this run made.
// Alias-free, like the setup.
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { scratchDatabasePrefix, TEST_DATABASE_ENV, TEST_DATABASE_PREFIX } from './database-env';

export default async function globalTeardown(): Promise<void> {
  const testUrl = process.env[TEST_DATABASE_ENV];
  const adminUrl = process.env['DATABASE_URL'];
  if (!testUrl || !adminUrl) return;
  const name = new URL(testUrl).pathname.slice(1);
  if (!name.startsWith(TEST_DATABASE_PREFIX)) throw new Error(`Refusing to drop ${name}: not a throwaway test database`);
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const db = drizzle({ client });
    // Scratch databases a scenario left behind (it timed out, or its clean-up failed): this run's only, by name prefix
    // (spec 016 T013). Other runs on the same server keep theirs.
    const leftovers = await db.execute<{ datname: string }>(
      sql`select datname from pg_database where starts_with(datname, ${scratchDatabasePrefix(name)})`,
    );
    for (const { datname } of leftovers.rows) {
      await db.execute(sql`drop database if exists ${sql.identifier(datname)} with (force)`);
    }
    await db.execute(sql`drop database if exists ${sql.identifier(name)} with (force)`);
  } finally {
    await client.end();
  }
}
