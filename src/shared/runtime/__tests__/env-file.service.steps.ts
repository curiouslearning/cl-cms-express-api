import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { repoRoot } from '@test/support/bash';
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

  given('the committed .env.example as the env file', () => {
    copyFileSync(path.join(repoRoot, '.env.example'), file);
  });

  when(
    /^the env file is loaded into an environment with the Cloud SQL settings "(.*)", "(.*)" and "(.*)"$/,
    (instance: string, user: string, database: string) => {
      target = { CLOUD_SQL_CONNECTION_NAME: instance, DB_IAM_USER: user, DB_NAME: database };
      loadEnvFile(file, target);
    },
  );

  then(/^the environment should not have "(.*)"$/, (key: string) => {
    expect(target[key]).toBeUndefined();
  });

  then(/^the loaded database settings should be the Cloud SQL instance "(.*)"$/, (instance: string) => {
    expect(loadEnv(target).database).toMatchObject({ cloudSql: { instanceConnectionName: instance } });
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
