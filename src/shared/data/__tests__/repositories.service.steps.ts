import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '@/features/engines';
import { createRepositories, type Repositories } from '../repositories';

const AT = new Date('2026-12-29T10:00:00.000Z');
const BY = 'editor@curiouslearning.org';
/** The fixtures' one language that can be deleted. */
const EMPTY = 'haitian-creole';

const steps: StepDefinitions = ({ given, when, then }) => {
  let repositories: Repositories | undefined;
  let failure: unknown;
  let fresh: () => Promise<Repositories> = () => Promise.reject(new Error('No repositories were described'));
  let outcomes: { offset: number; listed: boolean; stored: boolean }[] = [];

  const build = (run: () => Repositories): void => {
    repositories = undefined;
    failure = undefined;
    try {
      repositories = run();
    } catch (error: unknown) {
      failure = error;
    }
  };

  when('I build the repositories for "mock"', () => {
    build(() => createRepositories('mock'));
  });

  when('I build the repositories for "postgres" without a database', () => {
    build(() => createRepositories('postgres'));
  });

  when('I build the repositories for "mock" with the engines repository replaced', () => {
    build(() =>
      createRepositories('mock', {
        overrides: { engines: createMockEnginesRepository({ engines: [], cores: [], engineSlugs: [], coreSlugs: [] }) },
      }),
    );
  });

  then(/^the engines should be "(.*)"$/, async (slugs: string) => {
    expect(failure).toBeUndefined();
    expect((await repositories?.engines.findAll())?.map((e) => e.slug).join(', ')).toBe(slugs);
  });

  given(/^mock repositories with the pilot manifest "(.*)" of a language without content and the group "(.*)"$/, (manifestId: string, groupId: string) => {
    const made = { version: 1, description: '', createdAt: AT, createdBy: BY, updatedAt: AT, updatedBy: BY };
    outcomes = [];
    fresh = async () => {
      const built = createRepositories('mock');
      await built.gameManifests.insert({ manifest: { id: manifestId, purpose: 'pilot', state: 'development', langCode: EMPTY, name: 'Pilot', ...made }, entries: [] });
      await built.groups.insert({ id: groupId, code: 'pilot-north', name: 'North', status: 'open', ...made });
      return built;
    };
  });

  // One of the two starts 0 to 40 turns of the event loop's microtask queue after the other, so every overlap is tried.
  when(/^giving "(.*)" to "(.*)" and deleting (the manifest|its language) overlap in every way$/, async (manifestId: string, groupId: string, what: string) => {
    const after = async (turns: number, run: () => Promise<unknown>): Promise<unknown> => {
      for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
      return run();
    };
    for (let offset = -40; offset <= 40; offset += 1) {
      const { gameManifests, groups, languages } = await fresh();
      await Promise.allSettled([
        after(Math.max(0, offset), () =>
          groups.write(groupId, ({ group }) => ({ group, manifests: [{ groupId, langCode: EMPTY, manifestId, givenAt: AT, givenBy: BY }] })),
        ),
        after(Math.max(0, -offset), () =>
          what === 'its language'
            ? languages.deleteByCode(EMPTY)
            : gameManifests.remove(manifestId, (_manifest, listing) => {
                if (listing.length > 0) throw new Error('A group lists it');
              }),
        ),
      ]);
      const listed = ((await groups.findById(groupId))?.manifests ?? []).length > 0;
      const stored = (await gameManifests.findById(manifestId)) !== undefined;
      outcomes.push({ offset, listed, stored });
    }
  });

  then('the group should never list a manifest that is gone', () => {
    expect(outcomes.filter(({ listed, stored }) => listed && !stored)).toEqual([]);
    expect(outcomes).toHaveLength(81);
  });

  then(/^building should fail with "(.*)"$/, (message: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'repositories.service.feature'))], [steps]);
