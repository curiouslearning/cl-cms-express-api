import { pgTable, text } from 'drizzle-orm/pg-core';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Database } from '../client';
import { insertMissing, single } from '../rows';

const things = pgTable('things', { id: text('id').primaryKey() });

const steps: StepDefinitions = ({ when, then }) => {
  let statements = 0;

  then(/^taking the single "(.*)" row of a list with one row should give that row$/, (what: string) => {
    expect(single([{ id: 'a' }], what)).toEqual({ id: 'a' });
  });

  then(/^taking the single "(.*)" row of an empty list should fail with "(.*)"$/, (what: string, message: string) => {
    expect(() => single([], what)).toThrow(message);
  });

  when('I insert the missing rows of an empty list', async () => {
    statements = 0;
    // Any use of the database counts as a statement.
    const db = new Proxy({} as Database, {
      get: () => {
        statements += 1;
        return () => db;
      },
    });
    await insertMissing(db, things, []);
  });

  then('no statement should have been sent', () => {
    expect(statements).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'rows.service.feature'))], [steps]);
