import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import dbConfig from '../../../jest.db.config';
import { TEST_CONNECT_TIMEOUT_MS } from '../database';
import { featurePath } from '../test-app';

const root = path.resolve(__dirname, '../../..');

/** A file's own limit, or a hook's in a `…_TIMEOUT_MS` constant. A wait for a connection is not such a limit. */
const LIMITS = /\bjest\.setTimeout\(([\d_]+)\)|\b(?!\w*CONNECT_TIMEOUT_MS)\w+_TIMEOUT_MS\s*=\s*([\d_]+)/g;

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
      [...readFileSync(path.join(root, file), 'utf8').matchAll(LIMITS)].map(([, inCall, inConstant]) => ({
        file,
        ms: Number((inCall ?? inConstant ?? '').replaceAll('_', '')),
      })),
    );
    expect(limits.length).toBeGreaterThan(10);
    expect(limits.filter(({ ms }) => ms < Number(dbConfig.testTimeout))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'test-limits.service.feature'))], [steps]);
