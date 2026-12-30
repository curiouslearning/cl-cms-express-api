import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { NotFoundError } from '@/shared/http/errors';
import type { GameAssetType } from '@/shared/data/asset-registry';
import { createMockRequirementsRepository } from '../requirements.repository.mock';
import {
  createRequirementsService,
  type ImportResult,
  type LibraryItemsPort,
  type PackageOutcome,
  type RequirementsService,
} from '../requirements.service';
import { REQUIREMENT_SETS } from '../requirements.sets';
import type { AssetCheck, CheckResult, LibraryItem, RequirementList, Rule, Scope, VersionView } from '../requirements.types';
import { parseRequirementsFile } from '../requirements.validation';

const ADMIN = 'admin@example.com';

const rule = (key: string, assetType: GameAssetType, minCount: number): Rule => ({
  key,
  label: key,
  assetType,
  filter: {},
  minCount,
  validations: [{ type: 'audioRequired', severity: 'blocking' }],
});

const letters = (minCount: number, key = 'letters'): Rule => rule(key, 'grapheme', minCount);

/** "letters:grapheme:1, words:word:0" */
const rulesOf = (spec: string): Rule[] =>
  spec.split(',').map((part) => {
    const [key = '', type = '', min = '0'] = part.trim().split(':');
    return rule(key, type as GameAssetType, Number(min));
  });

const fileOf = (rules: Rule[]) => ({ formatVersion: 1, note: 'From a file', rules });

const letter = (index: number): LibraryItem => ({
  id: `g${String(index)}`,
  key: `en.grapheme.g${String(index)}`,
  text: `g${String(index)}`,
  audioState: 'linked',
});

const word = (text: string): LibraryItem => ({ id: `w-${text}`, key: `en.word.${text}`, text, audioState: 'linked' });

/** The one app the fake library knows (until a step deletes it). */
const KNOWN_APP = '40000000-0000-4000-8000-000000000001';

const engine = (engineSlug: string): Scope => ({ engineSlug, coreSlug: null });
const book = (coreSlug: string, engineSlug: string): Scope => ({ engineSlug, coreSlug });

/** `the engine "crwp"` or `the book "my-family" of "crwp"` (Git Issue #72). */
const scopeNamed = (whose: string): Scope => {
  const ofEngine = /^the engine "([\w-]+)"$/.exec(whose);
  if (ofEngine?.[1] !== undefined) return engine(ofEngine[1]);
  const ofBook = /^the book "([\w-]+)" of "([\w-]+)"$/.exec(whose);
  if (ofBook?.[1] !== undefined && ofBook[2] !== undefined) return book(ofBook[1], ofBook[2]);
  throw new Error(`No scope called ${whose}`);
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let engines: string[] = [];
  let books: string[] = [];
  let packageFile: unknown;
  let service: RequirementsService;
  let saved: VersionView | undefined;
  let error: unknown;
  let result: CheckResult;
  let list: RequirementList;
  let imported: ImportResult;
  let outcome: PackageOutcome;
  let words: { item: LibraryItem; stones: number }[] = [];
  let apps = new Set<string>();
  let checkError: unknown;
  let assetCheck: AssetCheck;
  let ownLibraryReads = 0;
  let requestError: unknown;

  const attempt = async (save: () => Promise<VersionView>) => {
    error = undefined;
    saved = undefined;
    try {
      saved = await save();
    } catch (caught) {
      error = caught;
    }
  };

  const tryCheck = async (scope: Scope, language: string) => {
    checkError = undefined;
    try {
      result = await service.check(scope, language);
    } catch (caught) {
      checkError = caught;
    }
  };

  const saveList = (scope: Scope, rules: Rule[], baseRevision?: number) =>
    attempt(() =>
      service.save(scope, { note: 'test', rules, ...(baseRevision === undefined ? {} : { baseRevision }) }, ADMIN),
    );

  const pickUp = async (slug: string, file: unknown) => {
    packageFile = file;
    const save = await service.openPackage({ kind: 'engine', engineSlug: slug, bookSlug: '', zipPath: '/tmp/x.zip', uploadedBy: ADMIN });
    outcome = await save();
  };

  given(/^the engine "(\w+)", and the engine "(\w+)" with the book "([\w-]+)"$/, (first: string, second: string, core: string) => {
    engines = [first, second];
    books = [`${second}/${core}`];
  });

  given(/^English has (\d+) letters with audio$/, (count: string) => {
    const items = Array.from({ length: Number(count) }, (_, index) => letter(index));
    words = [];
    apps = new Set([KNOWN_APP]);
    const library: LibraryItemsPort = {
      list: ({ type, offset, limit }) => {
        ownLibraryReads += 1;
        const matching = type === 'grapheme' ? items : type === 'word' ? words.map(({ item }) => item) : [];
        return Promise.resolve({ items: matching.slice(offset, offset + limit), total: matching.length });
      },
    };
    // One second per call, so the log's order is the order things happened.
    let tick = 0;
    service = createRequirementsService({
      library,
      wordSegments: () => Promise.resolve(new Map(words.map(({ item, stones }) => [item.id, stones]))),
      appExists: (id) => Promise.resolve(apps.has(id)),
      languageExists: (code) => Promise.resolve(code === 'en'),
      engineExists: (slug) => Promise.resolve(engines.includes(slug)),
      coreExists: (slug, core) => Promise.resolve(books.includes(`${slug}/${core}`)),
      repository: createMockRequirementsRepository(),
      drafts: REQUIREMENT_SETS,
      readPackage: () => Promise.resolve(packageFile),
      now: () => new Date(Date.UTC(2026, 10, 16) + (tick += 1000)),
    });
  });

  given(
    /^English has the words "(\w+)" in (\d+) stones and "(\w+)" in (\d+) stones$/,
    (first: string, firstStones: string, second: string, secondStones: string) => {
      words = [
        { item: word(first), stones: Number(firstStones) },
        { item: word(second), stones: Number(secondStones) },
      ];
    },
  );

  given(/^the "(\w+)" list has a letters rule used by the app "(.+)"$/, async (slug: string, app: string) => {
    await service.save(engine(slug), { note: 'engine', rules: [{ ...letters(1), filter: { usedBy: app } }] }, ADMIN);
  });

  given(/^the app "(.+)" is deleted$/, (app: string) => {
    apps.delete(app);
  });

  given(/^an admin saved a "(\w+)" list needing (\d+) letters?$/, async (slug: string, count: string) => {
    await saveList(engine(slug), [letters(Number(count))]);
    expect(error).toBeUndefined();
  });

  given(/^the "(\w+)" list has the rules "(.+)"$/, async (slug: string, spec: string) => {
    await service.save(engine(slug), { note: 'engine', rules: rulesOf(spec) }, ADMIN);
  });

  given(/^the book "([\w-]+)" of "(\w+)" has the rules "(.+)"$/, async (core: string, slug: string, spec: string) => {
    await service.save(book(core, slug), { note: 'book', rules: rulesOf(spec) }, ADMIN);
  });

  when(/^the "(\w+)" list is read$/, async (slug: string) => {
    list = await service.get(engine(slug));
  });

  when(/^an admin saves a "(\w+)" list needing (\d+) letters?$/, (slug: string, count: string) =>
    saveList(engine(slug), [letters(Number(count))]),
  );

  when(/^an admin saves a "(\w+)" list needing (\d+) letters?, started from version (\d+)$/, (slug: string, count: string, base: string) =>
    saveList(engine(slug), [letters(Number(count))], Number(base)),
  );

  when(/^an admin saves a list needing (\d+) letters? for the book "([\w-]+)" of "(\w+)"$/, (count: string, core: string, slug: string) =>
    saveList(book(core, slug), [letters(Number(count))]),
  );

  when(/^an admin saves a "(\w+)" list with two rules keyed "(\w+)"$/, (slug: string, key: string) =>
    saveList(engine(slug), [letters(1, key), letters(2, key)]),
  );

  when(/^an admin activates version (\d+) of "(\w+)"$/, async (revision: string, slug: string) => {
    await service.activate(engine(slug), Number(revision), ADMIN);
  });

  when(/^an admin dry-runs a "(\w+)" list needing (\d+) letters? in English$/, async (slug: string, count: string) => {
    result = await service.dryRun(engine(slug), 'en', [letters(Number(count))]);
  });

  when(/^the book "([\w-]+)" of "(\w+)" is checked in English$/, async (core: string, slug: string) => {
    result = await service.check(book(core, slug), 'en');
  });

  when(/^an admin imports a file for "(\w+)" needing (\d+) letters?$/, async (slug: string, count: string) => {
    imported = await service.importFile(engine(slug), parseRequirementsFile(fileOf([letters(Number(count))])), ADMIN);
  });

  when(/^an engine ZIP for "(\w+)" carries a requirements file needing (\d+) letters?$/, (slug: string, count: string) =>
    pickUp(slug, fileOf([letters(Number(count))])),
  );

  when(/^an admin dry-runs a "(\w+)" list of words with at most (\d+) stones in English$/, async (slug: string, max: string) => {
    const stonesRule: Rule = {
      key: 'words',
      label: 'words',
      assetType: 'word',
      filter: {},
      minCount: 0,
      validations: [{ type: 'maxStones', severity: 'blocking', max: Number(max) }],
    };
    result = await service.dryRun(engine(slug), 'en', [stonesRule]);
  });

  when(/^an engine ZIP for "(\w+)" carries a requirements file with a stones check on letters$/, (slug: string) =>
    pickUp(slug, fileOf([{ ...letters(1), validations: [{ type: 'maxStones', severity: 'warning', max: 3 }] }])),
  );

  when(
    /^an admin imports a file for "(\w+)" needing (\d+) letters?, saying not every item must pass$/,
    async (slug: string, count: string) => {
      const file = parseRequirementsFile(fileOf([{ ...letters(Number(count)), allMustPass: false }]));
      imported = await service.importFile(engine(slug), file, ADMIN);
    },
  );

  when(/^an admin saves a "(\w+)" list of letters used by the app "(.+)"$/, (slug: string, app: string) =>
    saveList(engine(slug), [{ ...letters(1), filter: { usedBy: app } }]),
  );

  when(/^an admin saves an empty "(\w+)" list$/, (slug: string) => saveList(engine(slug), []));

  when(/^an admin saves an empty list for the book "([\w-]+)" of "(\w+)"$/, (core: string, slug: string) =>
    saveList(book(core, slug), []),
  );

  when(/^"(\w+)" is checked in English$/, async (slug: string) => {
    result = await service.check(engine(slug), 'en');
  });

  when(/^"(\w+)" is checked in the language "(\w+)"$/, (slug: string, language: string) => tryCheck(engine(slug), language));

  when(/^the book "([\w-]+)" of "(\w+)" is checked in the language "(\w+)"$/, (core: string, slug: string, language: string) =>
    tryCheck(book(core, slug), language),
  );

  when(/^an engine ZIP for "(\w+)" carries a requirements file whose rule has (.+)$/, (slug: string, problem: string) => {
    const broken: Record<string, Rule> = {
      'a tag on letters': { ...letters(1), filter: { tag: 'ftm' } },
      'audio required twice': {
        ...letters(1),
        validations: [
          { type: 'audioRequired', severity: 'blocking' },
          { type: 'audioRequired', severity: 'warning' },
        ],
      },
      'a 41-character tag on words': { ...rule('words', 'word', 1), filter: { tag: 'x'.repeat(41) } },
      'a used by that is not an app id': { ...letters(1), filter: { usedBy: 'foo' } },
      // UI text is the parent app's, never a game's (Git Issue #43, FR-031).
      'a rule for UI text': { ...letters(1), assetType: 'ui_text' as unknown as Rule['assetType'] },
    };
    const chosen = broken[problem];
    if (!chosen) throw new Error(`No broken rule called "${problem}"`);
    return pickUp(slug, fileOf([chosen]));
  });

  when(/^an engine ZIP for "(\w+)" carries a requirements file with no rules$/, (slug: string) => pickUp(slug, fileOf([])));

  when(/^an engine ZIP for "(\w+)" carries no requirements file$/, (slug: string) => pickUp(slug, undefined));

  when(/^an engine ZIP for "(\w+)" carries a broken requirements file$/, (slug: string) => pickUp(slug, { formatVersion: 2 }));

  then(
    /^the dry run's "(\w+)" rule should have (\d+) matching and (\d+) passing$/,
    (key: string, matching: string, passing: string) => {
      expect(result.rules.find((checked) => checked.key === key)).toMatchObject({ matching: Number(matching), passing: Number(passing) });
    },
  );

  then(/^the "(\w+)" rule should have (\d+) matching and say "(.*)"$/, (key: string, matching: string, text: string) => {
    const checked = result.rules.find((candidate) => candidate.key === key);
    expect(checked?.matching).toBe(Number(matching));
    expect(checked?.note ?? '').toContain(text);
  });

  then(/^the package message should mention "(.*)"$/, (text: string) => {
    expect(outcome.outcome === 'invalid' ? outcome.message : '').toContain(text);
  });

  then('it should be the built-in draft, with no version number', () => {
    expect(list).toMatchObject({ engineSlug: 'ftm', coreSlug: null, source: 'built-in', revision: null });
    expect(list.rules.map((listed) => listed.key)).toEqual(['letters', 'words']);
  });

  then(/^saving should succeed with version (\d+), (active|not active)$/, (revision: string, state: string) => {
    expect(error).toBeUndefined();
    expect(saved).toMatchObject({ revision: Number(revision), active: state === 'active', source: 'admin', savedBy: ADMIN });
  });

  then(/^saving should fail with "(.+)"$/, (message: string) => {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(message);
  });

  then(
    /^checking "(\w+)" in English should use version (\d+) and be "(\w+)"$/,
    async (slug: string, revision: string, status: string) => {
      expect(await service.check(engine(slug), 'en')).toMatchObject({
        engineList: { revision: Number(revision), source: 'admin' },
        coreList: null,
        status,
      });
    },
  );

  then(/^the "(\w+)" log should read "(.+)"$/, async (slug: string, expected: string) => {
    const entries = await service.log(engine(slug));
    expect(entries.map((entry) => `${entry.action} ${String(entry.revision)}`).join(', ')).toBe(expected);
  });

  then(/^the dry run should be "(\w+)"$/, (status: string) => {
    expect(result).toMatchObject({ status, engineList: { revision: null, source: 'dry-run' } });
  });

  then(/^"(\w+)" should have (\d+) saved versions?$/, async (slug: string, count: string) => {
    expect(await service.versions(engine(slug))).toHaveLength(Number(count));
  });

  then(/^the check should say "([\w-]+)" with no rules$/, (status: string) => {
    expect(checkError).toBeUndefined();
    expect(result).toMatchObject({ status, engineList: null, coreList: null, rules: [] });
  });

  then(/^the check should fail with "(.+)"$/, (message: string) => {
    expect(checkError).toBeInstanceOf(Error);
    expect((checkError as Error).message).toContain(message);
  });

  then(/^the checked rules should be "(.+)"$/, (expected: string) => {
    const whose = (checked: CheckResult['rules'][number]) =>
      checked.origin === 'engine' ? 'from the engine' : checked.replaces ? 'replaced by the book' : 'added by the book';
    const described = result.rules.map((checked) => `${checked.key} ${whose(checked)} needing ${String(checked.needed)}`);
    expect(described.join(', ')).toBe(expected);
  });

  then(/^the import should have saved version (\d+) from "(\w+)", active$/, (revision: string, source: string) => {
    expect(imported).toMatchObject({ created: true, version: { revision: Number(revision), source, active: true } });
  });

  then('the import should have saved nothing', () => {
    expect(imported.created).toBe(false);
  });

  then(/^the package should be "(\w+)" as version (\d+)$/, (expected: string, revision: string) => {
    expect(outcome).toEqual({ outcome: expected, revision: Number(revision) });
  });

  then(/^the package should be "(\w+)"$/, (expected: string) => {
    expect(outcome.outcome).toBe(expected);
  });

  then(/^version (\d+) of "(\w+)" should be from "(\w+)", (active|not active)$/, async (revision: string, slug: string, source: string, state: string) => {
    expect(await service.version(engine(slug), Number(revision))).toMatchObject({ source, active: state === 'active' });
  });

  then(/^the "(\w+)" list should still be the built-in draft$/, async (slug: string) => {
    expect(await service.get(engine(slug))).toMatchObject({ source: 'built-in', revision: null });
  });

  when(/^"(\w+)" is checked for assets in English with a library opened for it holding the letter "(\w+)"$/, async (slug: string, text: string) => {
    const held: LibraryItem = { id: text, key: `en.grapheme.${text}`, text, audioState: 'linked' };
    ownLibraryReads = 0;
    assetCheck = await service.checkAssets(engine(slug), 'en', {
      list: ({ type, offset, limit }) => {
        const matching = type === 'grapheme' ? [held] : [];
        return Promise.resolve({ items: matching.slice(offset, offset + limit), total: matching.length });
      },
      wordSegments: () => new Map(),
    });
  });

  then("the service's own library should not have been read for that check", () => {
    expect(ownLibraryReads).toBe(0);
  });

  when(
    /^an admin (reads the list|reads version \d+|activates version \d+) of (the engine "[\w-]+"|the book "[\w-]+" of "[\w-]+")$/,
    async (request: string, whose: string) => {
      const scope = scopeNamed(whose);
      const revision = Number(/\d+/.exec(request)?.[0] ?? '0');
      requestError = undefined;
      try {
        if (request === 'reads the list') await service.get(scope);
        else if (request.startsWith('reads version')) await service.version(scope, revision);
        else await service.activate(scope, revision, ADMIN);
      } catch (caught) {
        requestError = caught;
      }
    },
  );

  then(/^it should fail with "(.+)"$/, (message: string) => {
    expect(requestError).toBeInstanceOf(NotFoundError);
    expect((requestError as Error).message).toBe(message);
  });

  when(/^"(\w+)" is checked for assets in English$/, async (slug: string) => {
    assetCheck = await service.checkAssets(engine(slug), 'en');
  });

  then(/^the rule "(\w+)" should have matched "(.+)"$/, (key: string, expected: string) => {
    const matched = assetCheck.rules.find((checked) => checked.key === key)?.matched ?? [];
    expect(matched.map((item) => `${item.id} ${item.key}`).join(', ')).toBe(expected);
  });

  then(/^the rule "(\w+)" should have matched nothing$/, (key: string) => {
    expect(assetCheck.rules.find((checked) => checked.key === key)?.matched).toEqual([]);
  });

  then(/^the rule "(\w+)" should carry the list's own rule, for (\d+) (\w+)$/, (key: string, minCount: string, assetType: string) => {
    expect(assetCheck.rules.find((checked) => checked.key === key)?.rule).toMatchObject({
      key,
      assetType,
      minCount: Number(minCount),
      filter: {},
    });
  });

  then(/^the dry run of "(\w+)" in English should name no matched items$/, async (slug: string) => {
    const dry: CheckResult = await service.dryRun(engine(slug), 'en', rulesOf('letters:grapheme:1, words:word:0'));
    expect(dry.rules.length).toBeGreaterThan(0);
    for (const checked of dry.rules) {
      expect(checked).not.toHaveProperty('matched');
      expect(checked).not.toHaveProperty('rule');
    }
  });

  then(/^the plain check of "(\w+)" in English should name no matched items$/, async (slug: string) => {
    const plain: CheckResult = await service.check(engine(slug), 'en');
    expect(plain.rules.length).toBeGreaterThan(0);
    for (const checked of plain.rules) {
      expect(checked).not.toHaveProperty('matched');
      expect(checked).not.toHaveProperty('rule');
    }
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'requirements.lists.service.feature'))], [steps]);
