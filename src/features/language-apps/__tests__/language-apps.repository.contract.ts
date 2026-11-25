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
    let removal: boolean | undefined;
    let putError: unknown;

    const at = (time: string): Date => new Date(`2026-11-25T${time}:00.000Z`);
    const current = async (key: string): Promise<LanguageAppOverrideRecord> => {
      const row = await find(key);
      if (row) return row;
      const [langCode, appKey] = split(key);
      return { langCode, appKey, state: 'on', title: null, sortOrder: null, updatedBy: 'admin@example.org', updatedAt: at('11:00') };
    };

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

    then(/^finding "(.*)" should give (a row with state "(.*)"|nothing)$/, async (key: string, what: string, state: string | undefined) => {
      const [langCode, appKey] = split(key);
      const row = await repo.find(langCode, appKey);
      if (what === 'nothing') expect(row).toBeUndefined();
      else expect(row).toMatchObject({ langCode, appKey, state });
    });

    when(
      /^I put "(.*)" with state "(.*)", (?:title "(.*)"|no title), (?:order (\d+)|no order), by "(.*)" at (\S+)$/,
      async (key: string, state: string, title: string | undefined, order: string | undefined, by: string, time: string) => {
        const [langCode, appKey] = split(key);
        await repo.put({
          langCode,
          appKey,
          state: state as AppState,
          title: title ?? null,
          sortOrder: order === undefined ? null : Number(order),
          updatedBy: by,
          updatedAt: at(time),
        });
      },
    );

    then(
      /^the override "(.*)" should have state "(.*)", title "(.*)", order (\d+), by "(.*)" at (\S+)$/,
      async (key: string, state: string, title: string, order: string, by: string, time: string) => {
        const [langCode, appKey] = split(key);
        expect(await find(key)).toEqual({ langCode, appKey, state, title, sortOrder: Number(order), updatedBy: by, updatedAt: at(time) });
      },
    );

    when(/^I remove "(.*)"$/, async (key: string) => {
      const [langCode, appKey] = split(key);
      removal = await repo.remove(langCode, appKey);
    });

    then(/^the removal should say (true|false)$/, (answer: string) => {
      expect(removal).toBe(answer === 'true');
    });

    when(/^I put many: (.*)$/, async (list: string) => {
      const rows = await Promise.all(
        list.split(', ').map(async (part) => {
          const [, key = '', order = ''] = /^"(.*)" order (\d+)$/.exec(part) ?? [];
          return { ...(await current(key)), sortOrder: Number(order), updatedAt: at('11:30') };
        }),
      );
      await repo.putMany(rows);
    });

    then(/^the override "(.*)" should have state "(.*)", (?:title "(.*)"|no title) and order (\d+)$/, async (key: string, state: string, title: string | undefined, order: string) => {
      expect(await find(key)).toMatchObject({ state, title: title ?? null, sortOrder: Number(order) });
    });

    when(/^I put many where the second row has the state "(.*)"$/, async (state: string) => {
      putError = undefined;
      const first = { ...(await current('en/ftm')), sortOrder: 9 };
      const second = { ...(await current('en/crwp:the-cat')), state: state as AppState };
      try {
        await repo.putMany([first, second]);
      } catch (error: unknown) {
        putError = error;
      }
    });

    then('the put should have failed', () => {
      expect(putError).toBeInstanceOf(Error);
    });

    when(/^I change the title of a returned "(.*)" row$/, async (key: string) => {
      const row = await find(key);
      if (row) row.title = 'changed';
    });
  };
