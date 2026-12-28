import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { appOptionsFromEnv, startOptionsFromEnv, type ServerAppOptions, type ServerStartOptions } from '../app-options';
import { loadEnv } from '../env';

const steps: StepDefinitions = ({ given, when, then }) => {
  let source: NodeJS.ProcessEnv = {};
  let options: ServerAppOptions;
  let start: ServerStartOptions;

  when("the server's start-up options are derived", () => {
    start = startOptionsFromEnv(loadEnv(source));
  });

  then(/^the test admins should (be|not be) seeded$/, (seeded: string) => {
    expect(start.seedTestAllowlist).toBe(seeded === 'be');
  });

  given(/^the environment "([^"=]*)=([^"]*)" and "([^"=]*)=([^"]*)"$/, (k1: string, v1: string, k2: string, v2: string) => {
    source = { [k1]: v1, [k2]: v2 };
  });

  given(/^the environment "([^"=]*)=([^"]*)", "([^"=]*)=([^"]*)" and "([^"=]*)=([^"]*)"$/, (k1: string, v1: string, k2: string, v2: string, k3: string, v3: string) => {
    source = { [k1]: v1, [k2]: v2, [k3]: v3 };
  });

  given('the environment:', (table: { name: string; value: string }[]) => {
    source = Object.fromEntries(table.map(({ name, value }) => [name, value]));
  });

  then(/^the app should use Firebase auth for project "(.*)" with the tenant "(.*)"$/, (projectId: string, tenantId: string) => {
    expect(options.authProvider).toBe('firebase');
    expect(options.firebase?.config).toMatchObject({ projectId, tenantId });
  });

  then('the app should use mock auth without Firebase settings', () => {
    expect(options.authProvider).toBe('mock');
    expect(options.firebase).toBeUndefined();
  });

  when("the server's app options are derived", () => {
    options = appOptionsFromEnv(loadEnv(source));
  });

  then('the test identity header should be off', () => {
    expect(options.testIdentity).toBeUndefined();
  });

  then('Secure cookies and HSTS should be on', () => {
    expect(options.secureCookies).toBe(true);
    expect(options.hsts).toBe(true);
  });

  then(/^the app's public API base should be "(.*)"$/, (base: string) => {
    expect(options.publicApiBase).toBe(base);
  });

  then(/^the app's MCP settings should be enabled (true|false), rate (\d+), write rate (\d+) and result limit (\d+)$/, (enabled: string, rate: string, write: string, limit: string) => {
    expect(options.mcp).toEqual({ enabled: enabled === 'true', rateMax: Number(rate), writeRateMax: Number(write), maxResultBytes: Number(limit) });
  });

  then(/^the app's library import concurrency should be (\d+)$/, (n: string) => {
    expect(options.libraryUpsert?.concurrency).toBe(Number(n));
  });

  then(/^the app's pack limits should be (\d+) files and (\d+) bytes$/, (files: string, bytes: string) => {
    expect(options.packLimits).toEqual({ maxFiles: Number(files), maxBytes: Number(bytes) });
  });

  then(/^the app's reviewer accounts should be switched (on|off)$/, (state: string) => {
    expect(options.reviewersEnabled).toBe(state === 'on');
  });

  then('localhost origins should not be allowed', () => {
    expect(options.cors.allowLocalhost).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'app-options.service.feature'))], [steps]);
