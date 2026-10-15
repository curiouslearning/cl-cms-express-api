import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '@/features/engines';
import { createRepositories, type Repositories } from '../repositories';

const steps: StepDefinitions = ({ when, then }) => {
  let repositories: Repositories | undefined;
  let failure: unknown;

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

  then(/^building should fail with "(.*)"$/, (message: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'repositories.service.feature'))], [steps]);
