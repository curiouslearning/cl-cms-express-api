import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresRegistryWriter } from '@/features/library';
import { phonicsFixtures, seedPhonics } from '@/features/phonics';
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

  let editedId = '';
  given('a seed grapheme was edited by hand and lost its registry row', async () => {
    const { db } = testDatabase();
    editedId = phonicsFixtures().graphemes[0]?.id ?? '';
    await db.execute(sql`update graphemes set text = 'edited-by-hand' where id = ${editedId}`);
    await db.execute(sql`delete from library_assets where id = ${editedId}`);
  });
  then('the registry text of that grapheme is the stored text', async () => {
    const result = await testDatabase().db.execute<{ text: string }>(sql`select text from library_assets where id = ${editedId}`);
    expect(result.rows[0]?.text).toBe('edited-by-hand');
  });
  then('the seed registered it exactly once', async () => {
    const result = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from library_assets where id = ${editedId}`);
    expect(result.rows[0]?.n).toBe(1);
  });

  const NEW_ID = '10000000-0000-4000-8000-0000000000ff';
  let seedFailed = false;
  when('a seed with a new grapheme runs against a registry that fails', async () => {
    const seed = phonicsFixtures();
    const at = new Date('2026-11-06T00:00:00.000Z');
    seed.graphemes.push({ id: NEW_ID, languageCode: 'en', text: 'zzq', notes: '', imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, createdAt: at, updatedAt: at });
    const real = createPostgresRegistryWriter();
    const failing = { ...real, register: () => Promise.reject(new Error('registry down')) };
    try {
      await seedPhonics(testDatabase().db, failing, seed);
    } catch {
      seedFailed = true;
    }
  });
  then('the seed should have failed', () => {
    expect(seedFailed).toBe(true);
  });
  then('the new grapheme should not exist', async () => {
    const result = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from graphemes where id = ${NEW_ID}`);
    expect(result.rows[0]?.n).toBe(0);
  });

  then(/^the registry should still hold (\d+) rows$/, async (n: string) => {
    const result = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from library_assets`);
    expect(result.rows[0]?.n).toBe(Number(n));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'registry.db.feature'))], [steps]);
