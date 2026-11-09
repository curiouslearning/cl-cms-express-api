import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createRepositories, type Repositories } from '../repositories';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repositories: Repositories;

  const build = (): Repositories => createRepositories('postgres', { db: testDatabase().db });

  given('repositories built for "postgres" on the seeded test database', async () => {
    await resetTestDatabase();
    repositories = build();
  });

  when(/^a language "(.*)" is added and the language "(.*)" is renamed "(.*)" through them$/, async (code: string, renamed: string, name: string) => {
    await repositories.languages.insert({
      code,
      tagId: 'Portuguese',
      displayName: 'Portuguese',
      displayNameNative: 'Português',
      languageInEnglishName: 'Portuguese',
      description: '',
      createdAt: new Date('2026-10-13T00:00:00.000Z'),
      status: 'active',
      script: 'Latin',
      direction: 'ltr',
    });
    await repositories.languages.update(renamed, { displayName: name });
  });

  and(/^the engine slug "(.*)" is reserved through them$/, async (slug: string) => {
    await repositories.engines.reserveEngineSlug({ slug, createdBy: null, createdAt: new Date('2026-10-13T00:00:00.000Z') });
  });

  and('the repositories are built again, as after a restart', () => {
    repositories = build();
  });

  then(/^the language codes should be "(.*)"$/, async (codes: string) => {
    expect((await repositories.languages.findAll()).map((l) => l.code).join(', ')).toBe(codes);
  });

  and(/^the language "(.*)" should be named "(.*)"$/, async (code: string, name: string) => {
    expect((await repositories.languages.findByCode(code))?.displayName).toBe(name);
  });

  and(/^the engine slug reservations should include "(.*)"$/, async (slug: string) => {
    expect((await repositories.engines.findEngineSlugReservations()).map((r) => r.slug)).toContain(slug);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'repositories.db.feature'))], [steps]);
