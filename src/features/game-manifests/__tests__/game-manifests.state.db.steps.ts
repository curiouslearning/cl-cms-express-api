import { defineFeature, loadFeature } from 'jest-cucumber';
import { sql } from 'drizzle-orm';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';

const feature = loadFeature(featurePath(__dirname, 'game-manifests.state.db.feature'));

/** The insert of the previous image: every column it knows, no state. */
const insertWithout = (id: string) => sql`
  insert into game_manifests (id, purpose, lang_code, name, description, version, created_at, created_by, updated_at, updated_by)
  values (${id}, 'study', 'en', 'Old image', '', 1, now(), 'system', now(), 'system')`;

defineFeature(feature, (test) => {
  test('A manifest stored without a state is in Production', ({ given, when, then, and }) => {
    given('a fresh database', async () => {
      await resetTestDatabase();
    });

    when('a manifest is stored without a state, as the previous image stores one', async () => {
      await testDatabase().db.execute(insertWithout('old-1'));
    });

    then(/^its state should be "(.*)"$/, async (state: string) => {
      const result = await testDatabase().db.execute<{ state: string }>(sql`select state from game_manifests where id = 'old-1'`);
      expect(result.rows[0]?.state).toBe(state);
    });

    and(/^storing a manifest in the state "(.*)" should be refused by the database$/, async (state: string) => {
      const insert = sql`
        insert into game_manifests (id, purpose, state, lang_code, name, description, version, created_at, created_by, updated_at, updated_by)
        values ('old-2', 'study', ${state}, 'en', 'Bad', '', 1, now(), 'system', now(), 'system')`;
      await expect(testDatabase().db.execute(insert)).rejects.toThrow();
    });
  });
});
