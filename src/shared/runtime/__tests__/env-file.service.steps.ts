import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { loadEnv } from '@/config/env';
import { loadEnvFile } from '../env-file';

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: string;
  let file: string;
  let target: NodeJS.ProcessEnv;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-env-'));
    file = path.join(scratch, '.env');
    target = {};
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  given(/^an env file containing "(.*)"$/, (content: string) => {
    writeFileSync(file, content.split('|').join('\n'));
  });

  when('the env file is loaded into an empty environment', () => {
    loadEnvFile(file, target);
  });

  when(/^the env file is loaded into an environment with "(.*)" = "(.*)"$/, (key: string, value: string) => {
    target = { [key]: value };
    loadEnvFile(file, target);
  });

  when('a missing env file is loaded into an empty environment', () => {
    loadEnvFile(path.join(scratch, 'missing.env'), target);
  });

  then(/^the environment should have "(.*)" = "(.*)"$/, (key: string, value: string) => {
    expect(target[key]).toBe(value);
  });

  then('the environment should be empty', () => {
    expect(target).toEqual({});
  });

  then(/^the environment should have only (\d+) variables?$/, (count: string) => {
    expect(Object.keys(target)).toHaveLength(Number(count));
  });

  then(/^the loaded configuration should use port (\d+)$/, (port: string) => {
    expect(loadEnv(target).PORT).toBe(Number(port));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'env-file.service.feature'))], [steps]);
