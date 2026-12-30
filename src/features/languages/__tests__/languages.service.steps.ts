import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { LanguageRecord, LanguagesRepository } from '../languages.repository';
import { createMockLanguagesRepository } from '../languages.repository.mock';
import { countGames, createLanguagesService, type SeedFromTemplateResult } from '../languages.service';
import type { LanguageStatus } from '../languages.status';
import type { LangContentRef, Language, LanguageCounts } from '../languages.types';
import { updateLanguageSchema } from '../languages.validation';

const feature = loadFeature(featurePath(__dirname, 'languages.service.feature'));

defineFeature(feature, (test) => {
  let packs: LangContentRef[];
  let clock: Date;
  let counts: ReturnType<typeof countGames>;
  let created: Language;
  let repo: LanguagesRepository;
  let listed: Language[];
  let thrown: unknown;
  let phonics: Record<string, number>;
  let appContents: Record<string, number>;
  let recordings: Record<string, number>;
  let snapshots: Record<string, number>;
  let libraryCounts: Map<string, LanguageCounts>;
  let libraryCalls: (string[] | undefined)[];
  let seedCalls: string[];
  let seedResult: SeedFromTemplateResult;
  let seeded: SeedFromTemplateResult;
  let rebuilds: string[];
  let before: LanguageRecord | undefined;
  let updated: Language | undefined;

  const service = () =>
    createLanguagesService({
      repository: repo,
      listLangContent: () => Promise.resolve(packs),
      countPhonics: (code) => Promise.resolve(phonics[code] ?? 0),
      countAppContents: (code) => Promise.resolve(appContents[code] ?? 0),
      countRecordings: (code) => Promise.resolve(recordings[code] ?? 0),
      countSnapshots: (code) => Promise.resolve(snapshots[code] ?? 0),
      liveCounts: (codes) => {
        libraryCalls.push(codes ? [...codes] : undefined);
        return Promise.resolve(new Map([...libraryCounts].filter(([code]) => codes === undefined || codes.includes(code))));
      },
      seedFromTemplate: (code) => {
        seedCalls.push(code);
        return Promise.resolve(seedResult);
      },
      onCreated: (code) => {
        rebuilds.push(`manifest of ${code}`);
        return Promise.resolve();
      },
      onChange: (reason) => {
        rebuilds.push(reason);
        return Promise.resolve();
      },
      now: () => clock,
    });

  const givenLibrary = (given: (pattern: RegExp, fn: (words: string, sentences: string, code: string) => void) => void): void => {
    given(/^the library holds (\d+) words and (\d+) sentences in "(.*)"$/, (words: string, sentences: string, code: string) => {
      libraryCounts.set(code, { graphemes: 0, phonemes: 0, words: Number(words), sentences: Number(sentences) });
    });
  };

  const givenSeeding = (given: (pattern: RegExp, fn: (words: string, sentences: string) => void) => void): void => {
    given(/^the seeding workflow creates (\d+) words and (\d+) sentences$/, (words: string, sentences: string) => {
      seedResult = { words: Number(words), sentences: Number(sentences) };
    });
  };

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
    recordings = {};
    snapshots = {};
    libraryCounts = new Map();
    libraryCalls = [];
    seedCalls = [];
    seedResult = { words: 0, sentences: 0 };
    repo = createMockLanguagesRepository();
    rebuilds = [];
    before = undefined;
    updated = undefined;
  });

  const whenChanging = (when: (pattern: RegExp, fn: (code: string, body: string) => Promise<void>) => void): void => {
    when(/^I change the language "(.*)" with (.*)$/, async (code: string, body: string) => {
      before = await repo.findByCode(code);
      thrown = await captureError(async () => {
        updated = await service().update(code, updateLanguageSchema.parse(JSON.parse(body)));
      });
    });
  };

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

  test("A language's number of games counts each game once, in whatever channel its packs are (Git Issue #45)", ({ given, when, then, and }) => {
    givenPacks(given);
    when('I list the languages', async () => {
      listed = await service().list();
    });
    then(/^the numbers of games should be "(.*)"$/, (expected: string) => {
      const games = expected.split(', ').map((each) => each.split(' '));
      expect(games.map(([code]) => [code, String(listed.find((language) => language.code === code)?.games)])).toEqual(games);
    });
    and('each should be the sum of the two old counts', () => {
      expect(listed.map(({ games }) => games)).toEqual(listed.map(({ gamesInProduction, gamesInDevelopment }) => gamesInProduction + gamesInDevelopment));
    });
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

  test('A created language gets its language manifest before the rebuild is asked (#121)', ({ when, then }) => {
    when(/^I create the language "(.*)" named "(.*)"$/, async (code: string, displayName: string) => {
      created = await service().create({ code, displayName, displayNameNative: '', description: '', script: 'Latin', direction: 'ltr' });
    });
    then(/^the language manifest of "(.*)" should have been asked for, then the rebuild "(.*)"$/, (code: string, reason: string) => {
      expect(rebuilds).toEqual([`manifest of ${code}`, reason]);
    });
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

  test("The list asks the library for every language's counts in one call", ({ given, when, then, and }) => {
    givenLibrary(given);
    when('I list the languages', async () => {
      listed = await service().list();
    });
    then('the library should have been asked once', () => {
      expect(libraryCalls).toEqual([undefined]);
    });
    and(/^"(.*)" should show (\d+) words and (\d+) sentences and "(.*)" should show 0 words$/, (code: string, words: string, sentences: string, other: string) => {
      expect(listed.find((l) => l.code === code)?.counts).toEqual({ graphemes: 0, phonemes: 0, words: Number(words), sentences: Number(sentences) });
      expect(listed.find((l) => l.code === other)?.counts.words).toBe(0);
    });
  });

  test('One language asks for its own counts only', ({ given, when, then }) => {
    givenLibrary(given);
    when(/^I get the language "(.*)"$/, async (code: string) => {
      created = await service().get(code);
    });
    then(/^the library should have been asked once for "(.*)"$/, (code: string) => {
      expect(libraryCalls).toEqual([[code]]);
      expect(created.counts.words).toBe(4);
    });
  });

  const racing = (to: LanguageStatus): LanguagesRepository => {
    const real = repo;
    let raced = false;
    return {
      ...real,
      setStatus: async (code, expected, next) => {
        if (!raced) {
          raced = true;
          await real.setStatus(code, expected, to);
        }
        return real.setStatus(code, expected, next);
      },
    };
  };

  test('A status change that lost a race is judged again against the new status', ({ given, when, then }) => {
    given(/^another editor retires "(.*)" just before my change is written$/, () => {
      repo = createMockLanguagesRepository();
      repo = racing('retired');
    });
    when(/^I change the status of "(.*)" to "(.*)"$/, async (code: string, to: string) => {
      thrown = await captureError(() => service().changeStatus(code, to as LanguageStatus));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });

  test('A status change that lost a race but is still allowed goes through', ({ given, when, then }) => {
    given(/^another editor moves "(.*)" to draft just before my change is written$/, () => {
      repo = createMockLanguagesRepository();
      repo = racing('draft');
    });
    when(/^I change the status of "(.*)" to "(.*)"$/, async (code: string, to: string) => {
      created = await service().changeStatus(code, to as LanguageStatus);
    });
    then(/^the language "(.*)" should now be "(.*)"$/, async (code: string, status: string) => {
      expect(created.status).toBe(status);
      expect((await repo.findByCode(code))?.status).toBe(status);
    });
  });

  test('A language cannot be moved when it is unknown', ({ when, then }) => {
    when(/^I change the status of "(.*)" to "(.*)"$/, async (code: string, to: string) => {
      thrown = await captureError(() => service().changeStatus(code, to as LanguageStatus));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });

  test('Seeding hands the language to the workflow and returns what it created', ({ given, when, then, and }) => {
    givenSeeding(given);
    when(/^I seed the language "(.*)" from the template$/, async (code: string) => {
      seeded = await service().seedFromTemplate(code);
    });
    then(/^the workflow should have been asked for "(.*)"$/, (code: string) => {
      expect(seedCalls).toEqual([code]);
    });
    and(/^the seeding result should be (\d+) words and (\d+) sentences$/, (words: string, sentences: string) => {
      expect(seeded).toEqual({ words: Number(words), sentences: Number(sentences) });
    });
  });

  test('Seeding reads only the language itself, not its counts', ({ given, when, then }) => {
    givenSeeding(given);
    when(/^I seed the language "(.*)" from the template$/, async (code: string) => {
      seeded = await service().seedFromTemplate(code);
    });
    then('the library should not have been asked', () => {
      expect(libraryCalls).toEqual([]);
      expect(seeded.words).toBe(3);
    });
  });

  test('Seeding an unknown language is not found and the workflow is not asked', ({ given, when, then, and }) => {
    givenSeeding(given);
    when(/^I seed the language "(.*)" from the template$/, async (code: string) => {
      thrown = await captureError(() => service().seedFromTemplate(code));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
    and('the workflow should not have been asked', () => {
      expect(seedCalls).toEqual([]);
    });
  });

  const givenCorrupt = (given: (pattern: RegExp, fn: (code: string, status: string) => void) => void): void => {
    given(/^the language "(.*)" is stored with the status "(.*)"$/, (code: string, status: string) => {
      const row = {
        code,
        tagId: code,
        displayName: code,
        displayNameNative: code,
        languageInEnglishName: code,
        description: '',
        createdAt: new Date(),
        status: status as LanguageStatus,
        script: 'Latin' as const,
        direction: 'ltr' as const,
      };
      repo = createMockLanguagesRepository([row]);
    });
  };

  test('One row with a stored status the machine does not know does not break the list', ({ given, when, then, and }) => {
    givenCorrupt(given);
    when('I list the languages', async () => {
      listed = await service().list();
    });
    then(/^the language "(.*)" should list no allowed transitions$/, (code: string) => {
      expect(listed.find((l) => l.code === code)?.allowedTransitions).toEqual([]);
    });
    and('the library should have been asked once', () => {
      expect(libraryCalls).toEqual([undefined]);
    });
  });

  test('Moving a language whose stored status is not valid is a server error, not a conflict', ({ given, when, then }) => {
    givenCorrupt(given);
    when(/^I change the status of "(.*)" to "(.*)"$/, async (code: string, to: string) => {
      thrown = await captureError(() => service().changeStatus(code, to as LanguageStatus));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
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

  test('Every refusal to delete ends by telling the editor to retire the language', ({ given, when, then }) => {
    given(/^the language "(.*)" has (\d+) graphemes, phonemes or words$/, (code: string, n: string) => {
      phonics[code] = Number(n);
    });
    when(/^I try to delete the language "(.*)"$/, async (code: string) => {
      thrown = await captureError(() => service().remove(code));
    });
    then(/^the error message should end with "(.*)"$/, (suffix: string) => {
      expect((thrown as Error).message.endsWith(suffix)).toBe(true);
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

  test('A language that has recordings cannot be deleted; one without can (Git Issue #39, R-60)', ({ given, when, then }) => {
    given(/^the language "(.*)" has (\d+) kept recordings$/, (code: string, n: string) => {
      recordings[code] = Number(n);
    });
    const tryToDelete = async (code: string): Promise<void> => {
      thrown = undefined;
      thrown = await captureError(() => service().remove(code));
    };
    when(/^I try to delete the language "(.*)"$/, tryToDelete);
    then(/^the refusal should be the conflict "(.*)"$/, (message: string) => {
      expectErrorNamed(thrown, 'ConflictError');
      expect((thrown as Error).message).toBe(message);
    });
    when(/^I try to delete the language "(.*)"$/, tryToDelete);
    then('nothing should be refused', () => {
      expect(thrown).toBeUndefined();
    });
  });

  test('A language whose only trace is a library snapshot cannot be deleted, and the refusal says so (Git Issue #58)', ({ given, when, then }) => {
    given(/^the language "(.*)" has (\d+) library snapshots$/, (code: string, n: string) => {
      snapshots[code] = Number(n);
    });
    const tryToDelete = async (code: string): Promise<void> => {
      thrown = undefined;
      thrown = await captureError(() => service().remove(code));
    };
    when(/^I try to delete the language "(.*)"$/, tryToDelete);
    then(/^the refusal should be the conflict "(.*)"$/, (message: string) => {
      expectErrorNamed(thrown, 'ConflictError');
      expect((thrown as Error).message).toBe(message);
    });
    when(/^I try to delete the language "(.*)"$/, tryToDelete);
    then('nothing should be refused', () => {
      expect(thrown).toBeUndefined();
    });
  });

  test('Something that refers to the language meanwhile wins, and the refusal names every kind (Git Issue #58)', ({ given, when, then }) => {
    given(/^something refers to the language "sw" just before it is deleted$/, () => {
      repo = { ...repo, deleteByCode: () => Promise.resolve('in-use') };
    });
    when(/^I try to delete the language "(.*)"$/, async (code: string) => {
      thrown = await captureError(() => service().remove(code));
    });
    then(/^the refusal should be the conflict "(.*)"$/, (message: string) => {
      expectErrorNamed(thrown, 'ConflictError');
      expect((thrown as Error).message).toBe(message);
    });
  });

  test('A change that leaves nothing to change answers the language as it is and asks for no rebuild (Git Issue #71)', ({ when, then, and }) => {
    whenChanging(when);
    then('the language should be answered as it is', async () => {
      expect(thrown).toBeUndefined();
      expect(before).toBeDefined();
      expect(await repo.findByCode('fr')).toEqual(before);
      expect(updated).toEqual(await service().get('fr'));
    });
    and('no rebuild should have been asked', () => {
      expect(rebuilds).toEqual([]);
    });
  });

  test('A change with nothing to change to an unknown language is not found (Git Issue #71)', ({ when, then, and }) => {
    whenChanging(when);
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
    and('no rebuild should have been asked', () => {
      expect(rebuilds).toEqual([]);
    });
  });

  test('A change asks for one rebuild (Git Issue #71)', ({ when, then, and }) => {
    whenChanging(when);
    then(/^the language "(.*)" should have the description "(.*)"$/, async (code: string, description: string) => {
      expect(thrown).toBeUndefined();
      expect(updated?.description).toBe(description);
      expect((await repo.findByCode(code))?.description).toBe(description);
    });
    and('one rebuild should have been asked', () => {
      expect(rebuilds).toEqual(['language updated']);
    });
  });
});
