import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import dbConfig from '../../../jest.db.config';
import { TEST_DATABASE_ENV } from '../database-env';
import { eventually, TEST_CONNECT_TIMEOUT_MS } from '../database';
import { featurePath } from '../test-app';

const root = path.resolve(__dirname, '../../..');

/** A file's own limit, or a hook's in a `…_TIMEOUT_MS` constant. A wait for a connection is not such a limit. */
const LIMITS = /\bjest\.setTimeout\(([\d_]+)\)|\b(?!(?:\w*_)?CONNECT_TIMEOUT_MS\b)\w+_TIMEOUT_MS\s*=\s*([\d_]+)/g;

/** The limits, in ms, that a test source sets. */
const limitsIn = (source: string): number[] =>
  [...source.matchAll(LIMITS)].map(([, inCall, inConstant]) => Number((inCall ?? inConstant ?? '').replaceAll('_', '')));

/** `eventually` on fake time for an effect that appears after `appearsAfterMs`, with or without a test database. */
async function waitFor(appearsAfterMs: number, database: string | undefined): Promise<'seen' | 'given up'> {
  const before = process.env[TEST_DATABASE_ENV];
  const setDatabase = (url: string | undefined): void => {
    if (url === undefined) Reflect.deleteProperty(process.env, TEST_DATABASE_ENV);
    else process.env[TEST_DATABASE_ENV] = url;
  };
  setDatabase(database);
  jest.useFakeTimers();
  try {
    const start = Date.now();
    const outcome = eventually(() => {
      if (Date.now() - start < appearsAfterMs) throw new Error('not yet');
    }).then(
      () => 'seen' as const,
      () => 'given up' as const,
    );
    await jest.advanceTimersByTimeAsync(appearsAfterMs + 1_000);
    return await outcome;
  } finally {
    jest.useRealTimers();
    setDatabase(before);
  }
}

const steps: StepDefinitions = ({ then, and }) => {
  then(/^a scenario, and each hook, of "npm run test:db" may take (\d+) seconds$/, (seconds: string) => {
    expect(dbConfig.testTimeout).toBe(Number(seconds) * 1000);
  });

  and(/^the test pool should wait (\d+) seconds for a connection$/, (seconds: string) => {
    expect(TEST_CONNECT_TIMEOUT_MS).toBe(Number(seconds) * 1000);
  });

  and('no test file should set a shorter limit for its scenarios or hooks', () => {
    const files = ['src', 'test']
      .flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true, encoding: 'utf8' }).map((file) => `${dir}/${file}`))
      .filter((file) => file.endsWith('.ts') && /^test\/|\/__tests__\//.test(file));
    const limits = files.flatMap((file) =>
      limitsIn(readFileSync(path.join(root, file), 'utf8')).map((ms) => ({ file, ms })),
    );
    expect(limits.length).toBeGreaterThan(10);
    expect(limits.filter(({ ms }) => ms < Number(dbConfig.testTimeout))).toEqual([]);
  });

  then(/^under "npm run test:db" an effect that appears after (\d+) seconds should still be seen$/, async (seconds: string) => {
    expect(await waitFor(Number(seconds) * 1000, 'postgres://a-test-database')).toBe('seen');
  });

  and(/^without a database one that has not appeared after (\d+) seconds should be given up$/, async (seconds: string) => {
    expect(await waitFor(Number(seconds) * 1000 + 100, undefined)).toBe('given up');
  });

  then(/^the test source "(.*)" should be read as (a limit|no limit)$/, (source: string, verdict: string) => {
    expect(limitsIn(source)).toEqual(verdict === 'a limit' ? [5000] : []);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'test-limits.service.feature'))], [steps]);
