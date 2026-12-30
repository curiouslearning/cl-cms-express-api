import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Express } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { parse } from 'yaml';
import { featurePath } from '@test/support/test-app';
import { withTestServer } from '@test/support/test-server';
import { createApp, startCms } from '@/app';
import { appOptionsFromEnv } from '@/config/app-options';
import { loadEnv, type Env } from '@/config/env';
import { createMockRepositories } from '@/shared/data/repositories';
import { createLogger } from '@/shared/http/logging';

const root = path.resolve(__dirname, '../../../..');
const quoted = (list: string): string[] => [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

interface Contract {
  paths: Record<string, unknown>;
  tags?: { name: string }[];
  components?: { schemas?: Record<string, unknown> };
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let pkg: PackageJson;
  let contract: Contract;
  let env: Env;
  let app: Express;
  let response: Response;

  given("the repository's package.json", () => {
    pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as PackageJson;
  });

  then(/^it should not depend on (.*)$/, (list: string) => {
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(names.length).toBeGreaterThan(5);
    expect(quoted(list).filter((name) => names.includes(name))).toEqual([]);
  });

  then(/^no script should run "(.*)"$/, (command: string) => {
    const scripts = Object.entries(pkg.scripts ?? {});
    expect(scripts.map(([name]) => name)).toContain('test:coverage');
    expect(scripts.filter(([, line]) => line.includes(command)).map(([name]) => name)).toEqual([]);
  });

  then(/^the repository should have no (.*)$/, (list: string) => {
    expect(existsSync(path.join(root, 'src/features'))).toBe(true);
    expect(quoted(list).filter((entry) => existsSync(path.join(root, entry)))).toEqual([]);
  });

  given(/^the contract in "(.*)"$/, (file: string) => {
    contract = parse(readFileSync(path.join(root, file), 'utf8')) as Contract;
  });

  then(/^it should have no path starting with "(.*)"$/, (prefix: string) => {
    const paths = Object.keys(contract.paths);
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter((route) => route.startsWith(prefix))).toEqual([]);
  });

  then(/^it should have no "(.*)" tag and no "(.*)" schema$/, (tag: string, schema: string) => {
    expect((contract.tags ?? []).map(({ name }) => name)).not.toContain(tag);
    expect(Object.keys(contract.components?.schemas ?? {})).not.toContain(schema);
  });

  given(/^an app built the way the server entry builds it, from the environment:$/, async (table: { name: string; value: string }[]) => {
    env = loadEnv(Object.fromEntries(table.map(({ name, value }) => [name, value])));
    const repositories = createMockRepositories();
    app = createApp({ repositories, ...appOptionsFromEnv(env), logger: createLogger({ level: 'silent' }) });
    await startCms({ repositories });
  });

  then(/^the loaded configuration should have no "(.*)" or "(.*)"$/, (first: string, second: string) => {
    expect(Object.keys(env)).not.toContain(first);
    expect(Object.keys(env)).not.toContain(second);
  });

  when(/^I GET "(.*)" from it$/, async (url: string) => {
    response = await withTestServer(app, (agent) => agent.get(url));
  });

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect(response.status).toBe(Number(status));
  });

  then(/^the response body should be (.*)$/, (json: string) => {
    expect(response.body).toEqual(JSON.parse(json) as unknown);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'data-source.service.feature'))], [steps]);
