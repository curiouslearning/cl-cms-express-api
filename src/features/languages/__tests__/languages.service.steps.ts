import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockLanguagesRepository } from '../languages.repository.mock';
import { countGames, createLanguagesService } from '../languages.service';
import type { LanguageStatus } from '../languages.status';
import type { LangContentRef, Language } from '../languages.types';

const feature = loadFeature(featurePath(__dirname, 'languages.service.feature'));

defineFeature(feature, (test) => {
  let packs: LangContentRef[];
  let clock: Date;
  let counts: ReturnType<typeof countGames>;
  let created: Language;
  let listed: Language[];
  let thrown: unknown;
  let phonics: Record<string, number>;
  let appContents: Record<string, number>;

  const service = () =>
    createLanguagesService({
      repository: createMockLanguagesRepository(),
      listLangContent: () => Promise.resolve(packs),
      countPhonics: (code) => Promise.resolve(phonics[code] ?? 0),
      countAppContents: (code) => Promise.resolve(appContents[code] ?? 0),
      now: () => clock,
    });

  const givenPacks = (given: (text: string, fn: (table: LangContentRef[]) => void) => void): void => {
    given('these language packs exist:', (table: LangContentRef[]) => {
      packs = table;
    });
  };

  beforeEach(() => {
    packs = [];
    clock = new Date();
    thrown = undefined;
    phonics = {};
    appContents = {};
  });

  test('A game counts as production when any of its language packs is in production', ({ given, when, then, and }) => {
    givenPacks(given);
    when('I count games per language', () => {
      counts = countGames(packs);
    });
    const expectCounts = (code: string, production: string, development: string): void => {
      expect(counts.get(code)).toEqual({ production: Number(production), development: Number(development) });
    };
    then(/^"(.*)" should have (\d+) production and (\d+) development game$/, expectCounts);
    and(/^"(.*)" should have (\d+) production and (\d+) development game$/, expectCounts);
  });

  test('The native name defaults to the display name', ({ given, when, then }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    when(/^I create the language "(.*)" named "(.*)"$/, async (code: string, displayName: string) => {
      created = await service().create({ code, displayName, displayNameNative: '', description: '', script: 'Latin', direction: 'ltr' });
    });
    then(
      /^the created language should have native name "(.*)" and be created at "(.*)"$/,
      (name: string, iso: string) => {
        expect(created).toMatchObject({ displayNameNative: name, createdAt: iso });
      },
    );
  });

  test('A new language is a draft with the moves the state machine allows', ({ when, then }) => {
    when(/^I create the language "(.*)" named "(.*)"$/, async (code: string, displayName: string) => {
      created = await service().create({ code, displayName, displayNameNative: '', description: '', script: 'Latin', direction: 'ltr' });
    });
    then(/^the created language should be a "(.*)" with allowed transitions "(.*)"$/, (status: string, allowed: string) => {
      expect(created.status).toBe(status);
      expect(created.allowedTransitions.join(',')).toBe(allowed);
    });
  });

  test('The list can be limited to some statuses', ({ when, then }) => {
    when(/^I list the languages with the status(?:es)? "(.*)"$/, async (statuses: string) => {
      listed = await service().list(statuses.split(',') as LanguageStatus[]);
    });
    then(/^the listed language codes should be "(.*)"$/, (codes: string) => {
      expect(listed.map((l) => l.code).join(',')).toBe(codes);
    });
  });

  test('A language with any content cannot be deleted', ({ given, when, then }) => {
    givenPacks(given);
    when(/^I try to delete the language "(.*)"$/, async (code: string) => {
      thrown = await captureError(() => service().remove(code));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });

  test('A language with phonics content cannot be deleted', ({ given, when, then }) => {
    given(/^the language "(.*)" has (\d+) graphemes, phonemes or words$/, (code: string, n: string) => {
      phonics[code] = Number(n);
    });
    when(/^I try to delete the language "(.*)"$/, async (code: string) => {
      thrown = await captureError(() => service().remove(code));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });

  test('A language that app contents use cannot be deleted (spec 010)', ({ given, when, then, and }) => {
    given(/^the language "(.*)" has (\d+) app contents$/, (code: string, n: string) => {
      appContents[code] = Number(n);
    });
    when(/^I try to delete the language "(.*)"$/, async (code: string) => {
      thrown = await captureError(() => service().remove(code));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
    and(/^the error message should mention "(.*)"$/, (text: string) => {
      expect((thrown as Error).message).toContain(text);
    });
  });
});
