import { defineFeature, loadFeature } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { languageAppOverridesTable } from '../language-apps.schema';
import type { AppState } from '../language-apps.types';

const feature = loadFeature(featurePath(__dirname, 'language-apps.overrides.db.feature'));

/** The Postgres error under drizzle's wrapper (`cause`), as code and constraint. */
const pgError = async (attempt: Promise<void>): Promise<{ code?: unknown; constraint?: unknown }> => {
  try {
    await attempt;
  } catch (error: unknown) {
    let current: unknown = error;
    for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth += 1) {
      const { code, constraint, cause } = current as { code?: unknown; constraint?: unknown; cause?: unknown };
      if (typeof code === 'string') return { code, constraint };
      current = cause;
    }
    throw error;
  }
  throw new Error('The insert succeeded');
};

const insert = async (key: string, state?: string): Promise<void> => {
  const at = key.indexOf('/');
  await testDatabase()
    .db.insert(languageAppOverridesTable)
    .values({
      langCode: key.slice(0, at),
      appKey: key.slice(at + 1),
      ...(state === undefined ? {} : { state: state as AppState }),
      updatedAt: new Date('2026-11-19T10:00:00.000Z'),
    });
};

defineFeature(feature, (test) => {
  const background = (given: (text: string, fn: () => Promise<void>) => void): void => {
    given('a fresh database', async () => {
      await resetTestDatabase();
    });
  };

  test('One row per language and app key', ({ given, when, then, and }) => {
    background(given);
    when(/^I insert the override "(.*)"$/, async (key: string) => {
      await insert(key);
    });
    then(
      /^inserting the override "(.*)" again should fail with SQLSTATE "(.*)" on "(.*)"$/,
      async (key: string, code: string, constraint: string) => {
        expect(await pgError(insert(key))).toEqual({ code, constraint });
      },
    );
    and(/^inserting the override "(.*)" should succeed$/, async (key: string) => {
      await expect(insert(key)).resolves.toBeUndefined();
    });
  });

  test('The state is on, off or removed', ({ given, then, and }) => {
    background(given);
    then(/^inserting the override "(.*)" with state "(.*)" should succeed$/, async (key: string, state: string) => {
      await expect(insert(key, state)).resolves.toBeUndefined();
    });
    and(
      /^inserting the override "(.*)" with state "(.*)" should fail with SQLSTATE "(.*)" on "(.*)"$/,
      async (key: string, state: string, code: string, constraint: string) => {
        expect(await pgError(insert(key, state))).toEqual({ code, constraint });
      },
    );
  });
});
