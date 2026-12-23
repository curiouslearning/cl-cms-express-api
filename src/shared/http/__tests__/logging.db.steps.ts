import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { errorFields, type LogFields } from '../logging';

const steps: StepDefinitions = ({ when, then }) => {
  let fields: LogFields = {};

  when(/^a query with the parameter "(.*)" read as a UUID fails on Postgres$/, async (value: string) => {
    const failure: unknown = await testDatabase()
      .db.execute(sql`select ${value}::uuid as id`)
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    if (failure === undefined) throw new Error('The query did not fail');
    fields = errorFields(failure, true);
  });

  then(/^its log fields should name "(.*)" with the SQLSTATE code "(.*)"$/, (name: string, code: string) => {
    expect(fields['err']).toMatchObject({ name, code });
  });

  then(/^its log fields should not contain "(.*)"$/, (text: string) => {
    expect(JSON.stringify(fields)).not.toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'logging.db.feature'))], [steps]);
