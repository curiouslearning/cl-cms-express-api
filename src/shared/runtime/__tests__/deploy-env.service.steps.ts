import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { parse } from 'yaml';
import { CONFIG_AUTH_PROVIDERS, ENV_KEYS, loadEnv } from '@/config/env';
import { AUTH_PROVIDERS } from '@/features/session';
import { bashPath, repoRoot, runBash, type BashResult } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

const LINE = /^([A-Z][A-Z0-9_]*): "([^"\\]*)"\s*$/;
const IGNORED = /^\s*(#.*)?$/;

const steps: StepDefinitions = ({ given, and, when, then }) => {
  let lines: string[] = [];
  let result: BashResult | undefined;
  let tempDir: string | undefined;

  afterEach(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
    result = undefined;
  });

  /** The file's variables, as the API would receive them. */
  const variables = (): Record<string, string> => {
    const parsed: unknown = parse(lines.join('\n'));
    expect(typeof parsed).toBe('object');
    const record = parsed as Record<string, unknown>;
    for (const value of Object.values(record)) expect(typeof value).toBe('string');
    return record as Record<string, string>;
  };

  given(/^the deploy env file "(.*)"$/, (file: string) => {
    lines = readFileSync(path.join(repoRoot, file), 'utf8').split(/\r?\n/);
  });

  const removeLine = (key: string): void => {
    const before = lines.length;
    lines = lines.filter((line) => !line.startsWith(`${key}:`));
    expect(lines.length).toBe(before - 1);
  };

  and(/^its "(.*)" line removed$/, removeLine);

  and(/^its "(.*)" line replaced by '(.*)'$/, (key: string, line: string) => {
    removeLine(key);
    lines.push(line);
  });

  and(/^the line '(.*)' added$/, (line: string) => {
    lines.push(line);
  });

  then('every line should be blank, a comment or KEY: "value"', () => {
    for (const line of lines) expect(IGNORED.test(line) || LINE.test(line)).toBe(true);
  });

  and('every key should be a variable the API reads', () => {
    for (const key of Object.keys(variables())) expect(ENV_KEYS).toContain(key);
  });

  and(/^it should not set "(.*)"$/, (key: string) => {
    expect(Object.keys(variables())).not.toContain(key);
  });

  then('the API should start with it and read', (table: { variable: string; value: string }[]) => {
    const env = loadEnv(variables()) as unknown as Record<string, unknown>;
    for (const { variable, value } of table) expect(String(env[variable])).toBe(value);
  });

  then('the API should refuse to start with it', () => {
    expect(() => loadEnv(variables())).toThrow(/ALLOW_MOCK_AUTH/);
  });

  and(/^it should set "(.*)" to "(.*)"$/, (key: string, value: string) => {
    expect(variables()[key]).toBe(value);
  });

  /** A bash array assignment in the safety check, e.g. `allowed_keys=(A B C)`. */
  const scriptList = (name: string): string[] => {
    const script = readFileSync(path.join(repoRoot, 'scripts/ci/check-deploy-env.sh'), 'utf8');
    const match = new RegExp(`^${name}=\\(([^)]*)\\)$`, 'm').exec(script);
    expect(match).not.toBeNull();
    return (match?.[1] ?? '').split(/\s+/).filter((item) => item.length > 0);
  };

  then(
    /^the safety check should allow exactly the variables the API reads, except (.*)$/,
    (list: string) => {
      const excepted = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
      expect(excepted.length).toBeGreaterThan(1);
      const expected = ENV_KEYS.filter((key) => !excepted.includes(key));
      expect([...scriptList('allowed_keys')].sort()).toEqual([...expected].sort());
    },
  );

  const knownProviders = (): string[] => [...scriptList('mock_providers'), ...scriptList('real_providers')];

  and('every sign-in provider the API configuration accepts should be known to the safety check', () => {
    // What src/config/env.ts accepts for AUTH_PROVIDER: a new provider there forces a decision in the script.
    for (const provider of CONFIG_AUTH_PROVIDERS) expect(knownProviders()).toContain(provider);
  });

  and(
    /^the safety check should only list sign-in providers the session feature defines, with only "(.*)" as mock sign-in$/,
    (mock: string) => {
      for (const provider of knownProviders()) expect(AUTH_PROVIDERS).toContain(provider);
      expect(scriptList('mock_providers')).toEqual([mock]);
    },
  );

  when(/^the safety check runs for "(.*)" with "(.*)" access$/, (env: string, access: string) => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'deploy-env-'));
    const file = path.join(tempDir, 'env.yaml');
    writeFileSync(file, `${lines.join('\n')}\n`);
    result = runBash('scripts/ci/check-deploy-env.sh', [bashPath(file), env, access]);
  });

  then('it should pass', () => {
    expect(result?.stderr).toBe('');
    expect(result?.status).toBe(0);
    expect(result?.stdout).toMatch(/OK/);
  });

  then(/^it should fail saying "(.*)"$/, (message: string) => {
    expect(result?.status).not.toBe(0);
    expect(result?.stderr).toContain(message);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'deploy-env.service.feature'))], [steps]);
