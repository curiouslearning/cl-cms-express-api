import type { StepDefinitions } from 'jest-cucumber';
import type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from '../language-apps.repository';
import type { AppState } from '../language-apps.types';

/** A table row of the Background; an empty state means "not given" (the column default applies). */
export interface OverrideSeedRow {
  langCode: string;
  appKey: string;
  state?: AppState;
  title: string | null;
  sortOrder: number | null;
  updatedBy: string;
  updatedAt: Date;
}

/** Builds a fresh repository holding exactly these rows. */
export type LanguageAppOverridesRepositoryFactory = (rows: OverrideSeedRow[]) => Promise<LanguageAppOverridesRepository>;

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));
const label = (row: LanguageAppOverrideRecord): string => `${row.langCode}/${row.appKey}`;
const split = (key: string): [string, string] => {
  const at = key.indexOf('/');
  return [key.slice(0, at), key.slice(at + 1)];
};

/** The contract every LanguageAppOverridesRepository implementation must pass (language-apps.repository.feature). */
export const languageAppOverridesRepositoryContract =
  (factory: LanguageAppOverridesRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: LanguageAppOverridesRepository;
    let deleted = 0;

    const find = async (key: string): Promise<LanguageAppOverrideRecord | undefined> => {
      const [langCode, appKey] = split(key);
      return (await repo.findByLanguages([langCode])).find((row) => row.appKey === appKey);
    };

    given('an overrides repository holding:', async (table: Record<string, string>[]) => {
      repo = await factory(
        table.map((row) => ({
          langCode: row['langCode'] ?? '',
          appKey: row['appKey'] ?? '',
          ...(row['state'] ? { state: row['state'] as AppState } : {}),
          title: row['title'] ? row['title'] : null,
          sortOrder: row['sortOrder'] ? Number(row['sortOrder']) : null,
          updatedBy: 'editor@example.org',
          updatedAt: new Date('2026-11-19T10:00:00.000Z'),
        })),
      );
      deleted = 0;
    });

    then(/^the overrides of "(.*)" should be "(.*)"$/, async (codes: string, keys: string) => {
      expect((await repo.findByLanguages(list(codes))).map(label)).toEqual(list(keys));
    });

    and(/^all overrides should be "(.*)"$/, async (keys: string) => {
      expect((await repo.findByLanguages()).map(label)).toEqual(list(keys));
    });

    then(
      /^the override "(.*)" should have state "(.*)", title "(.*)", order (\d+), updated by "(.*)"$/,
      async (key: string, state: string, title: string, order: string, by: string) => {
        const [langCode, appKey] = split(key);
        expect(await find(key)).toEqual({
          langCode,
          appKey,
          state,
          title,
          sortOrder: Number(order),
          updatedBy: by,
          updatedAt: new Date('2026-11-19T10:00:00.000Z'),
        });
      },
    );

    then(/^the override "(.*)" should have state "(.*)", no title and no order$/, async (key: string, state: string) => {
      expect(await find(key)).toMatchObject({ state, title: null, sortOrder: null });
    });

    when(/^I delete the overrides of "(.*)"$/, async (code: string) => {
      deleted = await repo.deleteByLanguage(code);
    });

    then(/^(\d+) overrides should have been deleted$/, (count: string) => {
      expect(deleted).toBe(Number(count));
    });

    when(/^I change the title of a returned "(.*)" row$/, async (key: string) => {
      const row = await find(key);
      if (row) row.title = 'changed';
    });
  };
