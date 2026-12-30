import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import dbConfig from '../../../jest.db.config';
import { TEST_CONNECT_TIMEOUT_MS } from '../database';
import { featurePath } from '../test-app';

const root = path.resolve(__dirname, '../../..');

const steps: StepDefinitions = ({ then, and }) => {
  then(/^a scenario, and each hook, of "npm run test:db" may take (\d+) seconds$/, (seconds: string) => {
    expect(dbConfig.testTimeout).toBe(Number(seconds) * 1000);
  });

  and(/^the test pool should wait (\d+) seconds for a connection$/, (seconds: string) => {
    expect(TEST_CONNECT_TIMEOUT_MS).toBe(Number(seconds) * 1000);
  });

  and('no test file should set a shorter limit for its scenarios or hooks', () => {
    const limits = readdirSync(path.join(root, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.steps.ts'))
      .flatMap((file) =>
        [...readFileSync(path.join(root, 'src', file), 'utf8').matchAll(/jest\.setTimeout\(([\d_]+)\)/g)].map(([, ms = '']) => ({
          file,
          ms: Number(ms.replaceAll('_', '')),
        })),
      );
    expect(limits.length).toBeGreaterThan(10);
    expect(limits.filter(({ ms }) => ms < Number(dbConfig.testTimeout))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'test-limits.service.feature'))], [steps]);
