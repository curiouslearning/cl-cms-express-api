import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresLanguagesRepository } from '../languages.repository.postgres';

const steps: StepDefinitions = ({ given, when, then }) => {
  given('a database at the head migration', async () => {
    await resetTestDatabase();
  });

  when('a language row is inserted without status, script and direction', async () => {
    await testDatabase().db.execute(
      sql`insert into languages (code, tag_id, display_name, display_name_native, language_in_english_name, description, created_at)
          values ('old', 'Old', 'Old', 'Old', 'Old', '', now())`,
    );
  });

  then(/^it reads as status "(.*)", script "(.*)" and direction "(.*)"$/, async (status: string, script: string, direction: string) => {
    const row = await createPostgresLanguagesRepository(testDatabase().db).findByCode('old');
    expect([row?.status, row?.script, row?.direction]).toEqual([status, script, direction]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'languages.defaults.db.feature'))], [steps]);
