import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import {
  createPostgresLanguageAppOverridesRepository,
  deleteLanguageAppOverrides,
  languageAppOverridesTable,
} from '@/features/language-apps';
import { createPostgresLanguagesRepository, type LanguagesRepository } from '@/features/languages';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let languages: LanguagesRepository;
  let failure: unknown;

  given(/^a fresh database where "(.*)" has (\d+) app overrides?$/, async (code: string, count: string) => {
    await resetTestDatabase();
    const rows = Array.from({ length: Number(count) }, (_, i) => ({
      langCode: code,
      appKey: `app-${String(i)}`,
      updatedAt: new Date('2026-11-19T10:00:00.000Z'),
    }));
    await testDatabase().db.insert(languageAppOverridesTable).values(rows);
  });

  and('a languages repository whose delete removes the overrides and then fails', () => {
    languages = createPostgresLanguagesRepository(testDatabase().db, {
      deleteDependents: async (tx, code) => {
        await deleteLanguageAppOverrides(tx, code);
        throw new Error('a later dependents step failed');
      },
    });
  });

  when(/^the language "(.*)" is deleted$/, async (code: string) => {
    failure = undefined;
    try {
      await languages.deleteByCode(code);
    } catch (error: unknown) {
      failure = error;
    }
  });

  then('the delete should have failed', () => {
    expect(failure).toBeInstanceOf(Error);
  });

  and(/^the language "(.*)" should still exist$/, async (code: string) => {
    expect(await languages.findByCode(code)).toBeDefined();
  });

  and(/^"(.*)" should still have (\d+) app overrides?$/, async (code: string, count: string) => {
    const overrides = createPostgresLanguageAppOverridesRepository(testDatabase().db);
    expect(await overrides.findByLanguages([code])).toHaveLength(Number(count));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'language-delete-dependents.db.feature'))], [steps]);
