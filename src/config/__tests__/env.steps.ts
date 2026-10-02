import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { loadEnv, type Env } from '../env';

const feature = loadFeature(featurePath(__dirname, 'env.feature'));

defineFeature(feature, (test) => {
  let source: NodeJS.ProcessEnv;
  let env: Env | undefined;
  let failure: Error | undefined;

  beforeEach(() => {
    source = {};
    env = undefined;
    failure = undefined;
  });

  const whenLoaded = (): void => {
    try {
      env = loadEnv(source);
    } catch (error: unknown) {
      failure = error as Error;
    }
  };

  test('Defaults are applied when variables are absent', ({ given, when, then, and }) => {
    given('an empty environment', () => {
      source = {};
    });
    when('the configuration is loaded', whenLoaded);
    then(/^the port should be (\d+)$/, (port: string) => {
      expect(env?.PORT).toBe(Number(port));
    });
    and(/^the environment should be "(.*)"$/, (nodeEnv: string) => {
      expect(env?.NODE_ENV).toBe(nodeEnv);
    });
  });

  test('An invalid port is rejected', ({ given, when, then }) => {
    given(/^the environment variable "(.*)" is set to "(.*)"$/, (key: string, value: string) => {
      source = { [key]: value };
    });
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  const givenVariable = (given: (m: RegExp, fn: (k: string, v: string) => void) => void): void => {
    given(/^the environment variable "(.*)" is set to "(.*)"$/, (key: string, value: string) => {
      source = { [key]: value };
    });
  };

  test('CMS data comes from mocks by default', ({ given, when, then }) => {
    given('an empty environment', () => {
      source = {};
    });
    when('the configuration is loaded', whenLoaded);
    then(/^the data source should be "(.*)"$/, (value: string) => {
      expect(env?.DATA_SOURCE).toBe(value);
    });
  });

  test('CORS origins are read as a comma-separated list', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^the allowed CORS origins should be "(.*)"$/, (list: string) => {
      expect(env?.CORS_ORIGINS).toEqual(list.split(','));
    });
  });

  test('Mock auth is refused in production', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  test('Mock auth in production requires an explicit opt-in', ({ given, when, then }) => {
    given(/^the environment variables "(.*)=(.*)" and "(.*)=(.*)"$/, (k1: string, v1: string, k2: string, v2: string) => {
      source = { [k1]: v1, [k2]: v2 };
    });
    when('the configuration is loaded', whenLoaded);
    then(/^the environment should be "(.*)"$/, (nodeEnv: string) => {
      expect(failure).toBeUndefined();
      expect(env?.NODE_ENV).toBe(nodeEnv);
    });
  });

  test('There is no default mock user', ({ given, when, then }) => {
    given(/^the environment variable "(.*)" is set to "(.*)"$/, (key: string, value: string) => {
      source = { [key]: value };
    });
    when('the configuration is loaded', whenLoaded);
    then(/^the configuration should not include "(.*)"$/, (key: string) => {
      expect(failure).toBeUndefined();
      expect(Object.keys(env ?? {})).not.toContain(key);
    });
  });
});
