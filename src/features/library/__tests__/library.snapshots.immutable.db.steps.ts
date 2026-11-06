import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createPostgresLibraryRepository, createPostgresRegistryWriter } from '../library.registry';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';

const steps: StepDefinitions = ({ given, when, then }) => {
  let message = '';
  let before = '';
  const state = async (): Promise<string> => {
    const { db } = testDatabase();
    const snapshots = await db.execute(sql`select * from library_snapshots order by id`);
    const items = await db.execute(sql`select * from library_snapshot_items order by snapshot_id, asset_id`);
    return JSON.stringify({ snapshots: snapshots.rows, items: items.rows });
  };

  given(/^the test database holds a snapshot of "([^"]*)"$/, async (language: string) => {
    await resetTestDatabase();
    const repo = createPostgresLibraryRepository(testDatabase().db, {
      registry: createPostgresRegistryWriter(),
      lockLanguage: () => Promise.resolve(true),
    });
    const result = await repo.snapshots.create(language, () => new Date('2026-11-06T09:00:00Z'), 'ed@example.org');
    expect(typeof result).toBe('object');
    before = await state();
    expect(before).toContain('snapshot_id');
    message = '';
  });
  when(/^I try to run "([^"]*)"$/, async (statement: string) => {
    try {
      await testDatabase().db.execute(sql.raw(statement));
    } catch (error: unknown) {
      const cause = (error as { cause?: { message?: string } }).cause;
      message = `${(error as Error).message} ${cause?.message ?? ''}`;
    }
  });
  then('the database should refuse it as immutable', () => {
    expect(message).toMatch(/immutable/);
  });
  then('the snapshot and its items should be unchanged', async () => {
    expect(await state()).toBe(before);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.snapshots.immutable.db.feature'))], [steps]);
