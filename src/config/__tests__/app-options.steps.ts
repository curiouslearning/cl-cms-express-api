import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { appOptionsFromEnv, type ServerAppOptions } from '../app-options';
import { loadEnv } from '../env';

const steps: StepDefinitions = ({ given, when, then }) => {
  let source: NodeJS.ProcessEnv = {};
  let options: ServerAppOptions;

  given(/^the environment "(.*)=(.*)" and "(.*)=(.*)"$/, (k1: string, v1: string, k2: string, v2: string) => {
    source = { [k1]: v1, [k2]: v2 };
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

  then('localhost origins should not be allowed', () => {
    expect(options.cors.allowLocalhost).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'app-options.feature'))], [steps]);
