import type { StepDefinitions } from 'jest-cucumber';
import type { LanguageRecord, LanguagesRepository } from '../languages.repository';
import type { LanguageDirection, LanguageScript, LanguageStatus } from '../languages.status';

export type LanguagesRepositoryFactory = () => Promise<LanguagesRepository>;

const language = (code: string, name: string, createdAt: string): LanguageRecord => ({
  code,
  tagId: name,
  displayName: name,
  displayNameNative: name,
  languageInEnglishName: name,
  description: '',
  createdAt: new Date(createdAt),
  status: 'draft',
  script: 'Latin',
  direction: 'ltr',
});

/** The contract every LanguagesRepository implementation must pass (languages.repository.feature). */
export const languagesRepositoryContract =
  (factory: LanguagesRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: LanguagesRepository;
    let result: unknown;
    let outcomes: unknown[] = [];

    given('a languages repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      outcomes = [];
    });

    then(/^the language codes should be "(.*)"$/, async (codes: string) => {
      expect((await repo.findAll()).map((l) => l.code).join(', ')).toBe(codes);
    });

    and(/^the language "(.*)" should have the description "(.*)"$/, async (code: string, description: string) => {
      expect((await repo.findByCode(code))?.description).toBe(description);
    });

    and(/^the language "(.*)" should not exist$/, async (code: string) => {
      expect(await repo.findByCode(code)).toBeUndefined();
    });

    when(
      /^I insert the language "(.*)" named "(.*)" created at "(.*)"$/,
      async (code: string, name: string, createdAt: string) => {
        result = await repo.insert(language(code, name, createdAt));
      },
    );

    then(/^the insert should return the language "(.*)"$/, async (code: string) => {
      expect(result).toEqual(await repo.findByCode(code));
      expect((result as LanguageRecord | undefined)?.code).toBe(code);
    });

    then('the insert should be refused', () => {
      expect(result).toBeUndefined();
    });

    and(/^the language "(.*)" should have been created at "(.*)"$/, async (code: string, createdAt: string) => {
      expect((await repo.findByCode(code))?.createdAt.toISOString()).toBe(createdAt);
    });

    and(/^the language "(.*)" should be named "(.*)"$/, async (code: string, name: string) => {
      expect((await repo.findByCode(code))?.displayName).toBe(name);
    });

    when(/^two requests insert the language "(.*)" at the same time$/, async (code: string) => {
      outcomes = await Promise.all([
        repo.insert(language(code, 'Zulu', '2026-10-13T00:00:00.000Z')),
        repo.insert(language(code, 'isiZulu', '2026-10-13T00:00:00.000Z')),
      ]);
    });

    then('exactly one insert should succeed', () => {
      expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    });

    when(/^I rename the language "(.*)" to "(.*)"$/, async (code: string, name: string) => {
      result = await repo.update(code, { displayName: name });
    });

    then(
      /^the language "(.*)" should have status "(.*)", script "(.*)" and direction "(.*)"$/,
      async (code: string, status: string, script: string, direction: string) => {
        const row = await repo.findByCode(code);
        expect([row?.status, row?.script, row?.direction]).toEqual([status, script, direction]);
      },
    );

    when(
      /^I insert the language "(.*)" named "(.*)" with script "(.*)" and direction "(.*)"$/,
      async (code: string, name: string, script: string, direction: string) => {
        result = await repo.insert({ ...language(code, name, '2026-10-13T00:00:00.000Z'), script: script as LanguageScript, direction: direction as LanguageDirection });
      },
    );

    when(/^I set the script of "(.*)" to "(.*)" and its direction to "(.*)"$/, async (code: string, script: string, direction: string) => {
      result = await repo.update(code, { script: script as LanguageScript, direction: direction as LanguageDirection });
    });

    when(/^I set the status of "(.*)" from "(.*)" to "(.*)"$/, async (code: string, from: string, to: string) => {
      result = await repo.setStatus(code, from as LanguageStatus, to as LanguageStatus);
    });

    then(/^the status change should return the language "(.*)" with status "(.*)"$/, (code: string, status: string) => {
      expect((result as LanguageRecord).code).toBe(code);
      expect((result as LanguageRecord).status).toBe(status);
    });

    then('the status change should report a stale status', () => {
      expect(result).toBe('stale');
    });

    then('the status change should return nothing', () => {
      expect(result).toBeUndefined();
    });

    when(
      /^two requests set the status of "(.*)" from "(.*)" to "(.*)" and to "(.*)"$/,
      async (code: string, from: string, first: string, second: string) => {
        outcomes = await Promise.all([
          repo.setStatus(code, from as LanguageStatus, first as LanguageStatus),
          repo.setStatus(code, from as LanguageStatus, second as LanguageStatus),
        ]);
      },
    );

    then('exactly one status change should succeed', () => {
      expect(outcomes.filter((outcome) => typeof outcome === 'object' && outcome !== null)).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome === 'stale')).toHaveLength(1);
    });

    when(/^I update the language "(.*)" with nothing$/, async (code: string) => {
      result = await repo.update(code, {});
    });

    then(/^the update should return the language "(.*)" named "(.*)"$/, async (code: string, name: string) => {
      expect(result).toEqual(await repo.findByCode(code));
      expect((result as LanguageRecord | undefined)?.displayName).toBe(name);
    });

    then('the update should return nothing', () => {
      expect(result).toBeUndefined();
    });

    when(/^I delete the language "(.*)"$/, async (code: string) => {
      result = await repo.deleteByCode(code);
    });

    then(/^the delete should report (true|false)$/, (expected: string) => {
      expect(result).toEqual(expected === 'true' ? { reviewerIds: [], groupIds: [] } : false);
    });
  };
