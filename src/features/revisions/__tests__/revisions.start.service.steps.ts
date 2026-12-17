import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { RevisionHead, StartResult } from '../revisions.repository';
import { startWithRetry } from '../revisions.start';

const head = (number: number): RevisionHead => ({
  number,
  state: 'running',
  startedBy: 'admin@curiouslearning.org',
  bucket: 'memory',
  startedAt: new Date('2026-11-20T09:25:00.000Z'),
  finishedAt: null,
  summary: null,
  warnings: [],
  error: null,
  rollbackOf: null,
  manifests: null,
});

class FakeDbError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let outcomes: string[] = [];
  let attempts = 0;
  let running: RevisionHead | undefined;
  let result: StartResult | undefined;
  let thrown: unknown;

  given(/^the start attempts will be "(.*)"$/, (list: string) => {
    outcomes = list.split(', ');
    attempts = 0;
    running = undefined;
    result = undefined;
    thrown = undefined;
  });

  given(/^revision (\d+) is running$/, (number: string) => {
    running = head(Number(number));
  });

  when('a publish starts with retries', async () => {
    try {
      result = await startWithRetry({
        attempt: () => {
          const outcome = outcomes[attempts] ?? 'started';
          attempts += 1;
          if (outcome === 'started') return Promise.resolve({ started: true, revision: head(1) });
          return Promise.reject(new FakeDbError(outcome, outcome === 'unique violation' ? '23505' : '08006'));
        },
        findRunning: () => Promise.resolve(running),
        isUniqueViolation: (error) => error instanceof FakeDbError && error.code === '23505',
      });
    } catch (error: unknown) {
      thrown = error;
    }
  });

  then(/^it should have started after (\d+) attempts?$/, (n: string) => {
    expect(result?.started).toBe(true);
    expect(attempts).toBe(Number(n));
  });

  then(/^it should not have started because revision (\d+) is running, after (\d+) attempts?$/, (number: string, n: string) => {
    expect(result).toEqual({ started: false, running: head(Number(number)) });
    expect(attempts).toBe(Number(n));
  });

  then(/^the unique violation should be thrown after (\d+) attempts$/, (n: string) => {
    expect((thrown as FakeDbError).code).toBe('23505');
    expect(attempts).toBe(Number(n));
  });

  then(/^the error "(.*)" should be thrown after (\d+) attempts?$/, (message: string, n: string) => {
    expect((thrown as Error).message).toBe(message);
    expect(attempts).toBe(Number(n));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.start.service.feature'))], [steps]);
