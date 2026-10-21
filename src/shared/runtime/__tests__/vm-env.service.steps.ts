import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { appOptionsFromEnv, startOptionsFromEnv } from '@/config/app-options';
import { ENV_KEYS, loadEnv, type Env } from '@/config/env';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';

const LINE = /^([A-Z][A-Z0-9_]*)=(.*)$/;
const IGNORED = /^\s*(#.*)?$/;

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let text = '';
  let env: Env | undefined;
  let scratch: string | undefined;

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  const variables = (): Record<string, string> => parseEnv(text) as Record<string, string>;

  given(/^the VM env example "(.*)"$/, (file: string) => {
    text = readFileSync(path.join(repoRoot, file), 'utf8').replace(/\r\n/g, '\n');
    env = undefined;
  });

  then('every line should be blank, a comment or KEY=value', () => {
    for (const line of text.split('\n')) expect(IGNORED.test(line) || LINE.test(line)).toBe(true);
  });

  and('every key should be a variable the API reads', () => {
    for (const key of Object.keys(variables())) expect(ENV_KEYS).toContain(key);
  });

  and(/^it should not set "(.*)", "(.*)", "(.*)" or "(.*)"$/, (...keys: string[]) => {
    for (const key of keys) expect(Object.keys(variables())).not.toContain(key);
  });

  and('its DATABASE_URL should carry no password', () => {
    expect(new URL(variables()['DATABASE_URL'] ?? '').password).toBe('');
  });

  when(/^it is loaded with its placeholders filled in and the password file holding "(.*)"$/, (password: string) => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-vm-'));
    const passwordFile = path.join(scratch, 'postgres_password');
    writeFileSync(passwordFile, `${password}\n`);
    const filled = parseEnv(text.replace(/<[^>]+>/g, 'example')) as Record<string, string>;
    env = loadEnv({ ...filled, DATABASE_PASSWORD_FILE: passwordFile });
  });

  then('the API should read', (table: { setting: string; value: string }[]) => {
    const read = env as unknown as Record<string, unknown>;
    for (const { setting, value } of table) {
      const actual = read[setting];
      const shown =
        typeof actual === 'string' || typeof actual === 'number' || typeof actual === 'boolean'
          ? String(actual)
          : Array.isArray(actual)
            ? actual.join(',')
            : actual === undefined || actual === null
              ? ''
              : JSON.stringify(actual);
      expect(shown).toBe(value);
    }
  });

  and(
    /^the database should be "(.*)" as "(.*)" with the password "(.*)" and a pool of (\d+)$/,
    (target: string, user: string, password: string, poolMax: string) => {
      const database = env?.database;
      if (!database || !('url' in database)) throw new Error('Expected a DATABASE_URL target');
      const url = new URL(database.url);
      expect(`${url.host}${url.pathname}`).toBe(target);
      expect(decodeURIComponent(url.username)).toBe(user);
      expect(decodeURIComponent(url.password)).toBe(password);
      expect(database.poolMax).toBe(Number(poolMax));
    },
  );

  and(
    /^the Firebase settings should be project "(.*)" with auth domain "(.*)" and no tenant$/,
    (projectId: string, authDomain: string) => {
      expect(env?.firebase).toMatchObject({ projectId, authDomain, tenantId: null });
    },
  );

  and(/^the app options should trust (\d+) proxy, mark cookies Secure and seed the test admins$/, (hops: string) => {
    if (!env) throw new Error('Not loaded');
    const options = appOptionsFromEnv(env);
    expect(options.trustProxy).toBe(Number(hops));
    expect(options.secureCookies).toBe(true);
    expect(options.cors.allowedOrigins).toEqual([]);
    expect(startOptionsFromEnv(env).seedTestAllowlist).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'vm-env.service.feature'))], [steps]);
