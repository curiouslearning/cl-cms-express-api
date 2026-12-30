import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ObjectStoreConfig } from '@/shared/storage/object-store-config';
import {
  contentConfigOf,
  loadContentStoreConfig,
  loadDatabaseConfig,
  loadEnv,
  loadEnvOrExit,
  loadObjectStoreConfig,
  loadPackLimits,
  warnIfPoolIsTight,
  type Env,
} from '../env';

const feature = loadFeature(featurePath(__dirname, 'env.service.feature'));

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

  const purgeSetting = (then: (m: RegExp, fn: (k: string, v: string) => void) => void): void => {
    then(/^the CDN purge setting "(.*)" should be "(.*)"$/, (key: string, value: string) => {
      expect(failure).toBeUndefined();
      expect(env?.[key as 'CLOUDFLARE_ZONE_ID' | 'CLOUDFLARE_CACHE_PURGE_TOKEN']).toBe(value === '(unset)' ? undefined : value);
    });
  };

  test('A CDN purge setting is trimmed, and empty means unset (Git Issue #49)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    purgeSetting(then);
  });

  test('A zone id that is not letters and digits stops start-up, without being repeated (Git Issue #49)', ({ given, when, then, and }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
    and(/^the failure should not repeat "(.*)"$/, (value: string) => {
      expect(failure?.message).not.toContain(value);
    });
  });

  test('A CDN purge setting loses the space around it (Git Issue #49)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    purgeSetting(then);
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
    given('the environment:', (table: { name: string; value: string }[]) => {
      source = Object.fromEntries(table.map(({ name, value }) => [name, value]));
    });
    when('the configuration is loaded', whenLoaded);
    then(/^the environment should be "(.*)"$/, (nodeEnv: string) => {
      expect(failure).toBeUndefined();
      expect(env?.NODE_ENV).toBe(nodeEnv);
    });
  });

  const givenEnvironment = (given: (m: string, fn: (table: { name: string; value: string }[]) => void) => void) => {
    given('the environment:', (table) => {
      source = Object.fromEntries(table.map(({ name, value }) => [name, value]));
    });
  };

  const databaseSettings = (then: (m: RegExp, fn: (...args: string[]) => void) => void): void => {
    then(
      /^the database settings should be "(.*)" with a pool of (\d+), idle (\d+) ms and connect timeout (\d+) ms$/,
      (url, poolMax, idleMs, connectTimeoutMs) => {
        expect(failure).toBeUndefined();
        expect(env?.database).toEqual({
          url,
          poolMax: Number(poolMax),
          idleMs: Number(idleMs),
          connectTimeoutMs: Number(connectTimeoutMs),
        });
      },
    );
  };

  test('Postgres mode reads the database settings, with defaults for the pool', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    databaseSettings(then);
  });

  test('The pool can be tuned in Postgres mode', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    databaseSettings(then);
  });

  const failsMentioning = (then: (m: RegExp, fn: (a: string, b: string) => void) => void): void => {
    then(/^loading should fail with a message mentioning "(.*)" and "(.*)"$/, (variable: string, reason: string) => {
      expect(env).toBeUndefined();
      expect(failure?.message).toContain(variable);
      expect(failure?.message).toContain(reason);
    });
  };

  test('Invalid database settings stop Postgres mode, naming the variable', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('Invalid pool settings stop Postgres mode, naming the variable', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('Mock mode does not read the database settings', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    then('there should be no database settings', () => {
      expect(failure).toBeUndefined();
      expect(env?.DATA_SOURCE).toBe('mock');
      expect(env?.database).toBeNull();
      expect(Object.keys(env ?? {})).not.toContain('DATABASE_URL');
      expect(Object.keys(env ?? {})).not.toContain('PG_POOL_MAX');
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
  describe('server start-up', () => {
    const lines: { msg: string; fields: Record<string, unknown> | undefined }[] = [];
    let exitCode: number | undefined;

    beforeEach(() => {
      lines.length = 0;
      exitCode = undefined;
    });

    const whenServerLoads = (): void => {
      const exited = new Error('exited');
      try {
        env = loadEnvOrExit(source, {
          logger: { error: (msg, fields) => lines.push({ msg, fields }) },
          exit: (code) => {
            exitCode = code;
            throw exited;
          },
        });
      } catch (error: unknown) {
        if (error !== exited) throw error;
      }
    };

    test('The server reports invalid configuration in one line and exits 1, without a stack trace', ({
      given,
      when,
      then,
      and,
    }) => {
      givenEnvironment(given);
      when('the server loads its configuration', whenServerLoads);
      then(/^it should log one "(.*)" line mentioning "(.*)"$/, (msg: string, variable: string) => {
        expect(lines).toHaveLength(1);
        expect(lines[0]?.msg).toBe(msg);
        expect(String(lines[0]?.fields?.['err'])).toContain(variable);
      });
      and('the line should not contain a stack trace', () => {
        expect(Object.keys(lines[0]?.fields ?? {})).toEqual(['err']);
        expect(String(lines[0]?.fields?.['err'])).not.toMatch(/\n\s+at /);
      });
      and(/^the server should exit with code (\d+)$/, (code: string) => {
        expect(exitCode).toBe(Number(code));
      });
    });

    test('The server starts on a valid configuration without logging or exiting', ({ given, when, then }) => {
      given('an empty environment', () => {
        source = {};
      });
      when('the server loads its configuration', whenServerLoads);
      then('nothing should be logged and the server should not exit', () => {
        expect(lines).toHaveLength(0);
        expect(exitCode).toBeUndefined();
        expect(env?.PORT).toBe(5713);
      });
    });
  });
  const publicApiBase = (then: (m: RegExp | string, fn: (value: string) => void) => void): void => {
    then(/^the public API base should be "(.*)"$/, (value: string) => {
      expect(failure).toBeUndefined();
      expect(env?.PUBLIC_API_BASE).toBe(value === '' ? undefined : value);
    });
  };

  test('The public API base is optional (spec 010)', ({ given, when, then }) => {
    given('an empty environment', () => {
      source = {};
    });
    when('the configuration is loaded', whenLoaded);
    then('the public API base should be unset', () => {
      expect(failure).toBeUndefined();
      expect(env?.PUBLIC_API_BASE).toBeUndefined();
    });
  });

  test('The public API base is an absolute http(s) URL, kept without trailing slashes (spec 010)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    publicApiBase(then);
  });

  test('Anything else is refused, naming the variable (spec 010)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  for (const title of [
    'The GCS object store driver needs its bucket (spec 009)',
    'An unknown object store driver is refused (spec 009)',
  ]) {
    test(title, ({ given, when, then }) => {
      givenVariable(given);
      when('the configuration is loaded', whenLoaded);
      then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
        expect(failure?.message).toContain(text);
      });
    });
  }

  // Firebase auth (spec 012) ---------------------------------------------------

  test('Firebase auth reads its web settings, with an optional tenant (spec 012)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    then(
      /^the Firebase settings should be project "(.*)", API key "(.*)", auth domain "(.*)" and tenant "(.*)"$/,
      (projectId: string, apiKey: string, authDomain: string, tenant: string) => {
        expect(failure).toBeUndefined();
        expect(env?.firebase).toEqual({ projectId, apiKey, authDomain, tenantId: tenant === '' ? null : tenant });
      },
    );
  });

  test('A missing or invalid Firebase setting stops Firebase auth, naming the variable (spec 012)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('Firebase auth without its settings at all names the first missing one (spec 012)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  test('Firebase auth in production needs no ALLOW_MOCK_AUTH (spec 012)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    then(/^the environment should be "(.*)"$/, (nodeEnv: string) => {
      expect(failure).toBeUndefined();
      expect(env?.NODE_ENV).toBe(nodeEnv);
    });
  });

  test('Mock auth does not read the Firebase settings (spec 012)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    then('there should be no Firebase settings', () => {
      expect(failure).toBeUndefined();
      expect(env?.firebase).toBeNull();
    });
  });

  // Cloud SQL connector (spec 013) ---------------------------------------------

  const cloudSqlSettings = (then: (m: RegExp, fn: (...args: string[]) => void) => void): void => {
    then(
      /^the database settings should be the Cloud SQL instance "(.*)" as "(.*)" on "(.*)" over "(.*)" with a pool of (\d+)$/,
      (instanceConnectionName, user, database, ipType, poolMax) => {
        expect(failure).toBeUndefined();
        expect(env?.database).toEqual({
          cloudSql: { instanceConnectionName, user, database, ipType },
          poolMax: Number(poolMax),
          idleMs: 30_000,
          connectTimeoutMs: 10_000,
        });
      },
    );
  };

  for (const title of [
    'Postgres mode reaches Cloud SQL through the connector as the IAM user (spec 013)',
    "The connector's IP type and the pool can be set (spec 013)",
  ]) {
    test(title, ({ given, when, then }) => {
      givenEnvironment(given);
      when('the configuration is loaded', whenLoaded);
      cloudSqlSettings(then);
    });
  }

  test('A missing or invalid Cloud SQL setting stops Postgres mode, naming the variable (spec 013)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('Mock mode does not read the Cloud SQL settings (spec 013)', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    then('there should be no database settings', () => {
      expect(failure).toBeUndefined();
      expect(env?.database).toBeNull();
    });
  });

  test('A value of REVIEWERS_ENABLED other than true, false, 1 or 0 stops the start-up (Git Issue #61)', ({ given, when, then }) => {
    // Its own expression: a leading space is part of the value.
    given(/^the environment variable "(.*?)" is exactly "([\s\S]*)"$/, (key: string, value: string) => {
      source = { [key]: value.replace('{space}', ' ') };
    });
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(env).toBeUndefined();
      expect(failure?.message).toContain(text);
    });
  });

  test('CMS_DEPLOYMENT with surrounding whitespace stops start-up (QA 012)', ({ given, when, then }) => {
    given(/^the environment variable "(.*)" is set to "(.*)"$/, (key: string, value: string) => {
      // Gherkin trims table cells, so the padding is added here: the value is " test ".
      source = { [key]: ` ${value} ` };
    });
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(env).toBeUndefined();
      expect(failure?.message).toContain(text);
    });
  });

  // Deployment name (spec 016 T015) ---------------------------------------------

  const exactly = (key: string, value: string): void => {
    // `\n` in the table stands for a line break (a marker that would add a line to `db status`).
    source = { [key]: value.replace(/\\n/g, '\n') };
  };

  test('CMS_DEPLOYMENT must be a safe name, never "none" (spec 016 T015)', ({ given, when, then, and }) => {
    given(/^the environment variable "(.*?)" is exactly "([\s\S]*)"$/, exactly);
    when('the configuration is loaded', whenLoaded);
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(env).toBeUndefined();
      expect(failure?.message).toContain(text);
    });
    and(/^the message should mention "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  test('Safe CMS_DEPLOYMENT names load as they are (spec 016 T015)', ({ given, when, then }) => {
    given(/^the environment variable "(.*?)" is exactly "([\s\S]*)"$/, exactly);
    when('the configuration is loaded', whenLoaded);
    then(/^CMS_DEPLOYMENT should be "(.*)"$/, (value: string) => {
      expect(failure).toBeUndefined();
      expect(env?.CMS_DEPLOYMENT).toBe(value);
    });
  });

  // Password file (spec 015) -----------------------------------------------------

  let scratch: string | undefined;
  let passwordFile = '';

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  const givenPasswordFile = (given: (m: RegExp, fn: (content: string) => void) => void): void => {
    given(/^a password file holding "(.*)"$/, (content: string) => {
      scratch = mkdtempSync(path.join(tmpdir(), 'cl-pw-'));
      passwordFile = path.join(scratch, 'postgres_password');
      writeFileSync(passwordFile, content.replace('<CRLF>', '\r\n').replace('<LF>', '\n'));
    });
  };

  const givenUrlAndFile = (and: (m: RegExp, fn: (url: string, which: string) => void) => void): void => {
    and(/^the environment with DATABASE_URL "(.*)" and DATABASE_PASSWORD_FILE (naming that file|naming a missing file)$/, (url, which) => {
      source = {
        DATA_SOURCE: 'postgres',
        DATABASE_URL: url,
        DATABASE_PASSWORD_FILE: which === 'naming that file' ? passwordFile : path.join(scratch ?? tmpdir(), 'missing'),
      };
    });
  };

  test('The database password can come from a file, so it never sits in the environment (spec 015)', ({ given, and, when, then }) => {
    givenPasswordFile(given);
    givenUrlAndFile(and);
    when('the configuration is loaded', whenLoaded);
    then(/^the database URL should carry the password "(.*)" for user "(.*)" on "(.*)"$/, (password: string, user: string, target: string) => {
      expect(failure).toBeUndefined();
      const database = env?.database;
      if (!database || !('url' in database)) throw new Error('Expected a URL database');
      const url = new URL(database.url);
      expect(decodeURIComponent(url.password)).toBe(password);
      expect(decodeURIComponent(url.username)).toBe(user);
      expect(`${url.host}${url.pathname}`).toBe(target);
    });
    and('the database scripts should read the same password', () => {
      const scripts = loadDatabaseConfig(source);
      expect(scripts).toEqual(env?.database);
    });
  });

  test('An unusable password file stops start-up, naming the variable, never the password (spec 015)', ({ given, and, when, then }) => {
    givenPasswordFile(given);
    givenUrlAndFile(and);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
    and(/^the message should not contain "(.*)"$/, (secret: string) => {
      expect(failure?.message).not.toContain(secret);
    });
  });

  test('A malformed DATABASE_URL next to the password file is refused naming DATABASE_URL (spec 015 T009)', ({ given, and, when, then }) => {
    givenPasswordFile(given);
    givenUrlAndFile(and);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
    and(/^the message should not contain "(.*)"$/, (secret: string) => {
      expect(failure?.message).not.toContain(secret);
    });
  });

  test('The password file does not go with the Cloud SQL connector (spec 015)', ({ given, and, when, then }) => {
    givenPasswordFile(given);
    and('the Cloud SQL settings with DATABASE_PASSWORD_FILE naming that file', () => {
      source = {
        DATA_SOURCE: 'postgres',
        CLOUD_SQL_CONNECTION_NAME: 'p:r:i',
        DB_IAM_USER: 'sa@p.iam',
        DB_NAME: 'cms',
        DATABASE_PASSWORD_FILE: passwordFile,
      };
    });
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  // MCP endpoint (spec 021) ----------------------------------------------------

  const mcpSettings = (then: (m: RegExp, fn: (a: string, b: string) => void) => void): void => {
    then(/^MCP should be enabled with rate limits (\d+) and (\d+)$/, (rate: string, write: string) => {
      expect(failure).toBeUndefined();
      expect([env?.MCP_ENABLED, env?.MCP_RATE_MAX, env?.MCP_WRITE_RATE_MAX]).toEqual([true, Number(rate), Number(write)]);
    });
  };

  const importConcurrency = (then: (m: RegExp, fn: (a: string) => void) => void): void => {
    then(/^the MCP import concurrency should be (\d+)$/, (n: string) => {
      expect(failure).toBeUndefined();
      expect(env?.MCP_UPSERT_CONCURRENCY).toBe(Number(n));
    });
  };

  test('The MCP endpoint is on by default outside production, with default rate limits (spec 021 FR-035)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    mcpSettings(then);
  });

  test('MCP can be turned off', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then('MCP should be disabled', () => {
      expect(failure).toBeUndefined();
      expect(env?.MCP_ENABLED).toBe(false);
    });
  });

  const failsNaming = (then: (m: RegExp, fn: (a: string) => void) => void): void => {
    then(/^loading should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(env).toBeUndefined();
      expect(failure?.message).toContain(text);
    });
  };

  test('MCP_ENABLED is required in production (spec 021 FR-035)', ({ given, when, then }) => {
    given(/^the environment variables "(.*)=(.*)" and "(.*)=(.*)"$/, (k1: string, v1: string, k2: string, v2: string) => {
      source = { [k1]: v1, [k2]: v2 };
    });
    when('the configuration is loaded', whenLoaded);
    failsNaming(then);
  });

  test('Production with MCP_ENABLED set loads', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    mcpSettings(then);
  });

  test('A bad MCP setting is refused naming the variable', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    failsNaming(then);
  });

  test('The MCP result limit defaults to 256 KB and can be set (CLT-158)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    then(/^the MCP result limit should be (\d+)$/, (limit: string) => {
      expect(failure).toBeUndefined();
      expect(env?.MCP_MAX_RESULT_BYTES).toBe(Number(limit));
    });
  });

  test('The library import concurrency defaults to 1 and can be set', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    importConcurrency(then);
  });

  test('The library import concurrency fits the database pool', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    importConcurrency(then);
  });

  test('A library import concurrency that could starve the pool stops start-up', ({ given, when, then }) => {
    givenEnvironment(given);
    when('the configuration is loaded', whenLoaded);
    failsNaming(then);
  });

  describe('pool headroom warning (CLT-163)', () => {
    const warnings: { msg: string; fields: Record<string, unknown> | undefined }[] = [];

    beforeEach(() => {
      warnings.length = 0;
    });

    /** What `server.ts` does: load the settings (invalid ones exit), then warn through the real logger. */
    const whenServerStarts = (): void => {
      const loaded = loadEnvOrExit(source, {
        logger: {
          error: (msg, fields) => {
            throw new Error(`${msg}: ${String(fields?.['err'])}`);
          },
        },
        exit: () => {
          throw new Error('the server exited');
        },
      });
      env = loaded;
      warnIfPoolIsTight(loaded, { warn: (msg, fields) => warnings.push({ msg, fields }) });
    };

    const oneWarning = (then: (m: RegExp, fn: (pool: string, concurrency: string, recommended: string) => void) => void): void => {
      then(/^it should log one warning naming PG_POOL_MAX (\d+), MCP_UPSERT_CONCURRENCY (\d+) and the recommended (\d+)$/, (pool, concurrency, recommended) => {
        expect(warnings).toHaveLength(1);
        expect(warnings[0]?.msg).toBe('PG_POOL_MAX leaves one connection for everything else while library imports run');
        expect(warnings[0]?.fields).toEqual({
          PG_POOL_MAX: Number(pool),
          MCP_UPSERT_CONCURRENCY: Number(concurrency),
          recommendedPoolMax: Number(recommended),
        });
      });
    };

    test('A pool that fits the library imports with nothing to spare starts with one warning (CLT-163)', ({ given, when, then }) => {
      givenEnvironment(given);
      when('the server starts with these settings', whenServerStarts);
      oneWarning(then);
    });

    test('PG_POOL_MAX 3 with the default import concurrency still starts, with the warning (CLT-163)', ({ given, when, then }) => {
      givenEnvironment(given);
      when('the server starts with these settings', whenServerStarts);
      oneWarning(then);
    });

    test('A pool with room to spare, or mock mode, starts without a warning (CLT-163)', ({ given, when, then }) => {
      givenEnvironment(given);
      when('the server starts with these settings', whenServerStarts);
      then('it should log no warning', () => {
        expect(env).toBeDefined();
        expect(warnings).toEqual([]);
      });
    });
  });

  // Public content bucket (spec 027) -------------------------------------------------------------------------------

  const givenDriver = (given: (m: RegExp, fn: (...args: string[]) => void) => void): void => {
    given(
      /^the object store driver "(.*)" with uploads bucket "(.*)", content bucket "(.*)" and public base "(.*)"$/,
      (driver, uploads, bucket, base) => {
        source = {
          OBJECT_STORE_DRIVER: driver,
          GCS_CMS_BUCKET: uploads,
          GCS_CONTENT_BUCKET: bucket,
          CONTENT_PUBLIC_BASE_URL: base,
        };
      },
    );
  };

  const localContentStore = (then: (m: RegExp, fn: (...args: string[]) => void) => void): void => {
    then(/^the content store should be the local folder "(.*)" with the public base "(.*)"$/, (dir, base) => {
      expect(failure).toBeUndefined();
      expect(contentConfigOf(env as Env)).toEqual({
        storeConfig: { driver: 'local', dir },
        publicBaseUrl: base === '' ? undefined : base,
      });
    });
  };

  const bucketContentStore = (then: (m: RegExp, fn: (...args: string[]) => void) => void): void => {
    then(/^the content store should be the bucket "(.*)" with the public base "(.*)"$/, (bucket, base) => {
      expect(failure).toBeUndefined();
      expect(contentConfigOf(env as Env)).toEqual({ storeConfig: { driver: 'gcs', bucket }, publicBaseUrl: base });
    });
  };

  test('Without a driver, content goes to the fixed local folder and no content setting is needed (spec 027)', ({
    given,
    when,
    then,
    and,
  }) => {
    given('an empty environment', () => {
      source = {};
    });
    when('the configuration is loaded', whenLoaded);
    then('the content settings should be unset', () => {
      expect(failure).toBeUndefined();
      expect(env?.GCS_CONTENT_BUCKET).toBeUndefined();
      expect(env?.CONTENT_PUBLIC_BASE_URL).toBeUndefined();
    });
    and(/^the content store should be the local folder "(.*)" with no public base$/, (dir: string) => {
      expect(contentConfigOf(env as Env)).toEqual({ storeConfig: { driver: 'local', dir }, publicBaseUrl: undefined });
    });
  });

  test('The gcs driver refuses missing or mismatched content settings, naming the variable (spec 027)', ({
    given,
    when,
    then,
  }) => {
    givenDriver(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('The gcs driver loads consistent content settings, the base with exactly one trailing slash (spec 027)', ({
    given,
    when,
    then,
  }) => {
    givenDriver(given);
    when('the configuration is loaded', whenLoaded);
    bucketContentStore(then);
  });

  test('The local driver ignores the content bucket and only checks a public base that is set (spec 027)', ({
    given,
    when,
    then,
  }) => {
    givenDriver(given);
    when('the configuration is loaded', whenLoaded);
    localContentStore(then);
  });

  test('The local driver refuses a public base that is not an http(s) URL (spec 027)', ({ given, when, then }) => {
    givenDriver(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('The local driver refuses a public base with a user name or password (spec 027, QA T004)', ({ given, when, then }) => {
    givenDriver(given);
    when('the configuration is loaded', whenLoaded);
    failsMentioning(then);
  });

  test('The content store settings refuse a gcs configuration without its bucket (spec 027)', ({ given, when, then }) => {
    let settings: Parameters<typeof contentConfigOf>[0] | undefined;
    given('loaded settings with the gcs driver and no content bucket', () => {
      settings = { OBJECT_STORE_DRIVER: 'gcs', GCS_CONTENT_BUCKET: undefined, CONTENT_PUBLIC_BASE_URL: undefined };
    });
    when('the content store settings are taken from them', () => {
      try {
        if (settings) contentConfigOf(settings);
      } catch (error: unknown) {
        failure = error as Error;
      }
    });
    then(/^that should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(failure?.message).toContain(text);
    });
  });

  test("The db scripts' object store check does not need the content settings (spec 027)", ({ given, when, then }) => {
    let config: ObjectStoreConfig | undefined;
    givenEnvironment(given);
    when('the object store settings alone are loaded', () => {
      config = loadObjectStoreConfig(source);
    });
    then(/^the object store should be the bucket "(.*)"$/, (bucket: string) => {
      expect(config).toEqual({ driver: 'gcs', bucket });
    });
  });

  let scriptConfig: { store: ObjectStoreConfig; limits: { maxFiles: number; maxBytes: number } } | undefined;
  let scriptRefusal: Error | undefined;
  const whenScriptSettings = (when: (m: string, fn: () => void) => void): void => {
    when('the content store settings and the pack limits alone are loaded', () => {
      scriptConfig = undefined;
      scriptRefusal = undefined;
      try {
        scriptConfig = { store: loadContentStoreConfig(source), limits: loadPackLimits(source) };
      } catch (error: unknown) {
        scriptRefusal = error as Error;
      }
    });
  };
  const scriptStores: Parameters<typeof test>[1] = ({ given, when, then }) => {
    givenEnvironment(given);
    whenScriptSettings(when);
    then(/^the content store should be "(\S+) (.*)" and the pack limits (\d+) files and (\d+) bytes$/, (driver: string, where: string, files: string, bytes: string) => {
      expect(scriptRefusal).toBeUndefined();
      expect(scriptConfig?.store).toEqual(driver === 'gcs' ? { driver, bucket: where } : { driver, dir: where });
      expect(scriptConfig?.limits).toEqual({ maxFiles: Number(files), maxBytes: Number(bytes) });
    });
  };

  test('The db scripts load the content store and the pack limits alone (spec 034)', scriptStores);
  test("The db scripts' content store is the local folder with the local driver (spec 034)", scriptStores);
  test("The db scripts' content store is checked as the API checks it (code review, T009)", ({ given, when, then }) => {
    givenEnvironment(given);
    whenScriptSettings(when);
    then(/^that should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(scriptRefusal?.message).toContain(text);
    });
  });
  test('The db scripts refuse bad content store or pack limit settings (spec 034)', ({ given, when, then }) => {
    givenEnvironment(given);
    whenScriptSettings(when);
    then(/^that should fail with a message mentioning "(.*)"$/, (text: string) => {
      expect(scriptRefusal?.message).toContain(text);
    });
  });

  const packLimits = (then: (m: RegExp, fn: (files: string, bytes: string) => void) => void): void => {
    then(/^the pack limits should be (\d+) files and (\d+) bytes$/, (files: string, bytes: string) => {
      expect(failure).toBeUndefined();
      expect({ files: env?.PACK_MAX_FILES, bytes: env?.PACK_MAX_BYTES }).toEqual({ files: Number(files), bytes: Number(bytes) });
    });
  };

  test('The pack limits default to 2000 files and 300 MiB (spec 028)', ({ when, then }) => {
    when('the configuration is loaded', whenLoaded);
    packLimits(then);
  });

  test('The pack file limit can be raised (spec 028)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    packLimits(then);
  });

  test('A bad pack limit is refused naming the variable (spec 028)', ({ given, when, then }) => {
    givenVariable(given);
    when('the configuration is loaded', whenLoaded);
    failsNaming(then);
  });
});
