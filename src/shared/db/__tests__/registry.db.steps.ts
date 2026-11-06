import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { seedDatabase } from '../seed';

/** Each asset table and the registry type of its rows. */
const ASSET_TABLES = [
  ['graphemes', 'grapheme'],
  ['phonemes', 'phoneme'],
  ['words', 'word'],
  ['syllables', 'syllable'],
  ['sentences', 'sentence'],
] as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  given('the test database is migrated and seeded', async () => {
    await resetTestDatabase();
  });

  when('the seed runs again', async () => {
    await seedDatabase(testDatabase().db);
  });

  then('every asset row should have exactly one live registry row, and the reverse', async () => {
    const { db } = testDatabase();
    for (const [table, type] of ASSET_TABLES) {
      const rows = await db.execute<{ id: string; language_code: string }>(sql`select id, language_code from ${sql.identifier(table)} order by id`);
      const registry = await db.execute<{ id: string; language_code: string }>(
        sql`select id, language_code from library_assets where asset_type = ${type} and retired_at is null order by id`,
      );
      expect({ table, rows: registry.rows }).toEqual({ table, rows: rows.rows });
    }
  });

  then(/^the registry should still hold (\d+) rows$/, async (n: string) => {
    const result = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from library_assets`);
    expect(result.rows[0]?.n).toBe(Number(n));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'registry.db.feature'))], [steps]);
