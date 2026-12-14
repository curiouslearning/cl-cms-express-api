import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { ActivationRecord, RequirementsRepository, RequirementVersionRecord, ScopeKey } from '../requirements.repository';
import type { Rule } from '../requirements.types';

/** Builds a fresh, empty repository. */
export type RequirementsRepositoryFactory = () => Promise<RequirementsRepository>;

/** "crwp" names an engine's own list; "crwp/the-cat" the list of the book "the-cat" of "crwp". */
const scopeOf = (name: string): ScopeKey => {
  const at = name.indexOf('/');
  return at < 0 ? { engineSlug: name, coreSlug: '' } : { engineSlug: name.slice(0, at), coreSlug: name.slice(at + 1) };
};

/** The quoted names of a step, in order: `"crwp", "ftm" and "crwp"`. */
const quoted = (text: string): string[] => [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');

/** `1, 3 and 2` */
const numbers = (text: string): number[] => text.split(/, | and /).map(Number);

const ADMIN = 'admin@example.org';
const START = Date.parse('2026-12-10T08:00:00.000Z');

const LETTERS: Rule = {
  key: 'letters',
  label: 'Letters',
  assetType: 'grapheme',
  filter: {},
  minCount: 1,
  validations: [{ type: 'audioRequired', severity: 'blocking' }],
};

/** Rules that set every optional part of a rule: a "used by" app, a tag, "all must pass" and each kind of validation. */
const FULL_RULES: Rule[] = [
  {
    key: 'letters',
    label: 'Letters with audio',
    assetType: 'grapheme',
    filter: { usedBy: '40000000-0000-4000-8000-000000000001' },
    minCount: 26,
    allMustPass: true,
    validations: [{ type: 'audioRequired', severity: 'blocking' }],
  },
  {
    key: 'animal-words',
    label: 'Animal words',
    assetType: 'word',
    filter: { tag: 'animals' },
    minCount: 0,
    validations: [
      { type: 'maxTextLength', severity: 'warning', max: 12 },
      { type: 'maxStones', severity: 'blocking', max: 4 },
    ],
  },
];

/** The contract every RequirementsRepository implementation must pass (requirements.repository.feature). */
export const requirementsRepositoryContract =
  (factory: RequirementsRepositoryFactory): StepDefinitions =>
  ({ given, when, then }) => {
    let repo: RequirementsRepository;
    let saved: RequirementVersionRecord[] = [];
    /** Each version as insertNext returned it, copied at once, by "<scope>#<revision>". */
    let asSaved = new Map<string, RequirementVersionRecord>();
    let fullVersion: RequirementVersionRecord | undefined;
    let lastActivation: ActivationRecord | undefined;
    let tick = 0;
    const nextTime = (): Date => new Date(START + (tick += 60_000));

    const keep = (name: string, row: RequirementVersionRecord): RequirementVersionRecord => {
      saved.push(row);
      asSaved.set(`${name}#${String(row.revision)}`, structuredClone(row));
      return row;
    };

    const save = async (name: string): Promise<RequirementVersionRecord> =>
      keep(
        name,
        await repo.insertNext({
          id: randomUUID(),
          ...scopeOf(name),
          note: `A list for ${name}`,
          rules: [LETTERS],
          source: 'admin',
          createdAt: nextTime(),
          createdBy: ADMIN,
        }),
      );

    const found = async (name: string, revision: number): Promise<RequirementVersionRecord> => {
      const row = await repo.findVersion(scopeOf(name), revision);
      if (!row) throw new Error(`No revision ${String(revision)} of "${name}"`);
      return row;
    };

    const firstSaved = (name: string, revision: number): RequirementVersionRecord => {
      const row = asSaved.get(`${name}#${String(revision)}`);
      if (!row) throw new Error(`Revision ${String(revision)} of "${name}" was not saved in this scenario`);
      return row;
    };

    /** Activates a revision as the service does: it replaces the scope's newest activation. */
    const activate = async (name: string, revision: number, at: Date): Promise<void> => {
      const previousRevision = (await repo.listActivations(scopeOf(name)))[0]?.revision ?? null;
      const row: ActivationRecord = {
        id: randomUUID(),
        ...scopeOf(name),
        versionId: (await found(name, revision)).id,
        revision,
        previousRevision,
        activatedAt: at,
        activatedBy: ADMIN,
      };
      await repo.insertActivation(row);
      lastActivation = structuredClone(row);
    };

    given('an empty requirements repository', async () => {
      repo = await factory();
      saved = [];
      asSaved = new Map();
      fullVersion = undefined;
      lastActivation = undefined;
      tick = 0;
    });

    given(/^(\d+) versions? of "([^"]+)"$/, async (count: string, name: string) => {
      for (let made = 0; made < Number(count); made += 1) await save(name);
    });

    when(/^versions are saved for (.+)$/, async (names: string) => {
      for (const name of quoted(names)) await save(name);
    });

    when(/^a version of "([^"]+)" is saved with every field set$/, async (name: string) => {
      const input = {
        id: randomUUID(),
        ...scopeOf(name),
        note: 'From the engine ZIP, with notes',
        rules: FULL_RULES,
        source: 'package' as const,
        createdAt: new Date('2026-12-10T08:30:15.250Z'),
        createdBy: 'uploader@example.org',
      };
      fullVersion = { ...structuredClone(input), revision: 1 };
      keep(name, await repo.insertNext(input));
    });

    when(/^revision (\d+) of "([^"]+)" is activated$/, (revision: string, name: string) => activate(name, Number(revision), nextTime()));

    when(/^revisions (.+) of "([^"]+)" are activated in that order, at the same moment$/, async (revisions: string, name: string) => {
      const at = nextTime();
      for (const revision of numbers(revisions)) await activate(name, revision, at);
    });

    when(/^every row read back for "([^"]+)" is changed$/, async (name: string) => {
      const scope = scopeOf(name);
      for (const row of saved) {
        row.note = 'changed';
        row.rules.push({ ...LETTERS, key: 'extra' });
      }
      const one = await found(name, 1);
      one.note = 'changed';
      one.rules.splice(0, 1);
      const all = await repo.listVersions(scope);
      for (const row of all) {
        row.revision = 99;
        row.rules.length = 0;
      }
      all.length = 0;
      const activations = await repo.listActivations(scope);
      for (const row of activations) row.revision = 99;
      activations.length = 0;
    });

    then(/^the saved revisions should be "(.*)"$/, (expected: string) => {
      expect(saved.map((row) => String(row.revision)).join(', ')).toBe(expected);
    });

    then(/^the versions of "([^"]+)" should be "(.*)"$/, async (name: string, expected: string) => {
      const rows = await repo.listVersions(scopeOf(name));
      expect(rows.map((row) => String(row.revision)).join(', ')).toBe(expected);
    });

    then(/^revision (\d+) of "([^"]+)" should be found$/, async (revision: string, name: string) => {
      expect(await found(name, Number(revision))).toEqual(firstSaved(name, Number(revision)));
    });

    then(/^revision (\d+) of "([^"]+)" should not be found$/, async (revision: string, name: string) => {
      expect(await repo.findVersion(scopeOf(name), Number(revision))).toBeUndefined();
    });

    then('the saved version should come back as given, with revision 1', () => {
      expect(saved).toEqual([fullVersion]);
    });

    then(/^revision (\d+) of "([^"]+)" should read back as saved$/, async (revision: string, name: string) => {
      expect(await found(name, Number(revision))).toEqual(fullVersion);
    });

    then(/^the versions of "([^"]+)" should read back as saved$/, async (name: string) => {
      expect(await repo.listVersions(scopeOf(name))).toEqual([fullVersion]);
    });

    then(/^revision (\d+) of "([^"]+)" should still read back as first saved$/, async (revision: string, name: string) => {
      expect(await found(name, Number(revision))).toEqual(firstSaved(name, Number(revision)));
      expect(await repo.listVersions(scopeOf(name))).toEqual([firstSaved(name, Number(revision))]);
    });

    then(/^the activations of "([^"]+)" should be "(.*)"$/, async (name: string, expected: string) => {
      const rows = await repo.listActivations(scopeOf(name));
      const described = rows.map((row) => `${String(row.revision)} after ${row.previousRevision === null ? 'none' : String(row.previousRevision)}`);
      expect(described.join(', ')).toBe(expected);
    });

    then(/^the newest activation of "([^"]+)" should read back with every field as given$/, async (name: string) => {
      expect((await repo.listActivations(scopeOf(name)))[0]).toEqual(lastActivation);
    });
  };
