import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createFakeCloudSqlConnector, type FakeCloudSqlConnector } from '@test/support/fake-cloud-sql-connector';
import { featurePath } from '@test/support/test-app';
import { describeFailure, migrateCommand, type DbFailure, rollbackCommand, runDbCommand, statusCommand, type DbCommand } from '../cli';
import { DB_EXIT, DbCommandError, exitCodeOf } from '../exit-codes';
import type { MigrationStatus, RollbackOptions, RollbackReport } from '../rollback';

/** A local URL: the pool never connects, because the probe sends no query. */
const DATABASE_URL = 'postgres://cms:cms@localhost:5432/cms_cli_probe';

const steps: StepDefinitions = ({ given, when, then }) => {
  let probe: DbCommand;
  let ran: boolean;
  let note: string | undefined;
  let touchFailed: boolean;
  let report: string | undefined;
  let failure: string | undefined;
  let scratch: string | undefined;

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  const reset = (): void => {
    cloudSqlDetected = false;
    marker = null;
    ran = false;
    note = undefined;
    touchFailed = false;
    report = undefined;
    failure = undefined;
  };

  let fake: FakeCloudSqlConnector = createFakeCloudSqlConnector();
  /** Stands in for the `cloudsqlsuperuser` query: no database is contacted in these scenarios. */
  let cloudSqlDetected = false;
  const isCloudSql = () => Promise.resolve(cloudSqlDetected);
  let marker: string | null = null;
  const deploymentOf = () => Promise.resolve(marker);

  given(/^the database turns out to be marked as the deployment "(.*)"$/, (name: string) => {
    marker = name;
  });

  given('the database turns out to be a Cloud SQL instance', () => {
    cloudSqlDetected = true;
  });

  given('a local probe command', () => {
    reset();
    probe = {
      local: true,
      objects: false,
      run: () => {
        ran = true;
        return Promise.resolve(undefined);
      },
    };
  });

  when(/^I run the probe against the URL "(.*)"$/, async (url: string) => {
    try {
      report = await runDbCommand('probe', { source: { DATABASE_URL: url }, commands: { probe }, isCloudSql, deploymentOf });
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
  });

  when(/^I run "db:(.*)" against the URL "(.*)"$/, async (command: string, url: string) => {
    reset();
    try {
      report = await runDbCommand(command, { source: { DATABASE_URL: url }, isCloudSql, deploymentOf });
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
  });

  const cloudSql = (instance: string, user: string, database: string): NodeJS.ProcessEnv => ({
    DATABASE_URL: '',
    CLOUD_SQL_CONNECTION_NAME: instance,
    DB_IAM_USER: user,
    DB_NAME: database,
  });

  when(
    /^I run the probe on the Cloud SQL instance "(.*)" as "(.*)" on "(.*)"$/,
    async (instance: string, user: string, database: string) => {
      fake = createFakeCloudSqlConnector();
      try {
        report = await runDbCommand('probe', {
          source: cloudSql(instance, user, database),
          commands: { probe },
          createConnector: fake.createConnector,
        });
      } catch (error: unknown) {
        failure = error instanceof Error ? error.message : String(error);
      }
    },
  );

  when(
    /^I run "db:(.*)" on the Cloud SQL instance "(.*)" as "(.*)" on "(.*)"$/,
    async (command: string, instance: string, user: string, database: string) => {
      reset();
      fake = createFakeCloudSqlConnector();
      try {
        report = await runDbCommand(command, { source: cloudSql(instance, user, database), createConnector: fake.createConnector });
      } catch (error: unknown) {
        failure = error instanceof Error ? error.message : String(error);
      }
    },
  );

  then(/^the connector should have been asked for "(.*)" with IAM auth$/, (instance: string) => {
    expect(fake.requests).toEqual([{ instanceConnectionName: instance, authType: 'IAM', ipType: 'PUBLIC' }]);
  });

  then(/^the report should mention "(.*)"$/, (text: string) => {
    expect(report).toContain(text);
  });

  then('the connector should have been closed', () => {
    expect(fake.closed()).toBe(true);
  });

  then('no connector should have been created', () => {
    expect(fake.created()).toBe(0);
  });

  let thrown: unknown;

  const run = async (
    command: string,
    source: NodeJS.ProcessEnv,
    commands?: Record<string, DbCommand>,
    args: readonly string[] = [],
  ): Promise<void> => {
    thrown = undefined;
    try {
      report = await runDbCommand(command, {
        source: { DATABASE_URL, ...source },
        isCloudSql,
        deploymentOf,
        args,
        ...(commands ? { commands } : {}),
      });
    } catch (error: unknown) {
      thrown = error;
      failure = error instanceof Error ? error.message : String(error);
    }
  };

  given('a probe command that needs files', () => {
    reset();
    probe = {
      local: true,
      objects: true,
      run: async ({ objects, env }) => {
        ran = true;
        note = env['PROBE_NOTE'];
        await objects.putBytes('probe/file.txt', new TextEncoder().encode('probe'), 'text/plain');
        return 'probe wrote probe/file.txt';
      },
    };
  });

  given('a probe command that does not need files', () => {
    reset();
    probe = {
      local: false,
      objects: false,
      run: async ({ objects }) => {
        ran = true;
        try {
          await objects.exists('anything');
        } catch {
          touchFailed = true;
        }
        return undefined;
      },
    };
  });

  when(
    /^I run the probe with OBJECT_STORE_DIR set to a scratch directory and PROBE_NOTE set to "(.*)"$/,
    async (value: string) => {
      scratch = mkdtempSync(path.join(tmpdir(), 'cl-cli-'));
      await run('probe', { OBJECT_STORE_DIR: scratch, PROBE_NOTE: value }, { probe });
    },
  );

  when(/^I run the probe with OBJECT_STORE_DRIVER set to "(.*)"$/, async (driver: string) => {
    await run('probe', { OBJECT_STORE_DRIVER: driver }, { probe });
  });

  when(/^I run the unknown command "(.*)" against the real command map$/, async (command: string) => {
    reset();
    await run(command, {});
  });

  then(/^the probe should have seen the note "(.*)"$/, (value: string) => {
    expect(failure).toBeUndefined();
    expect(note).toBe(value);
  });

  then("the scratch directory should hold the probe's file", () => {
    expect(existsSync(path.join(scratch ?? '', 'probe', 'file.txt'))).toBe(true);
  });

  then(/^the report should end with "(.*)"$/, (text: string) => {
    expect(report?.endsWith(text)).toBe(true);
    expect(report).toContain('db:probe: done (database cms_cli_probe on localhost:5432)');
  });

  then(/^it should fail naming "(.*)"$/, (text: string) => {
    expect(failure).toContain(text);
  });

  then('the probe should not have run', () => {
    expect(ran).toBe(false);
  });

  then('the probe should have run', () => {
    expect(failure).toBeUndefined();
    expect(ran).toBe(true);
  });

  let calls: string[] = [];

  let lockTimeout: number | undefined;

  given('a migrate command with stubbed migrations and marking', () => {
    reset();
    calls = [];
    lockTimeout = undefined;
    probe = migrateCommand({
      migrate: (_db, options) => {
        lockTimeout = options.lockTimeoutMs;
        calls.push('migrate');
        return Promise.resolve();
      },
      mark: (_db, deployment) => {
        calls.push(`mark ${deployment}`);
        return Promise.resolve();
      },
    });
  });

  when(/^I run it with CMS_DEPLOYMENT "(.*)"$/, async (deployment: string) => {
    await run('migrate', { CMS_DEPLOYMENT: deployment }, { migrate: probe });
  });

  when(/^I run it with MIGRATE_LOCK_TIMEOUT_MS "(.*)"$/, async (ms: string) => {
    await run('migrate', { MIGRATE_LOCK_TIMEOUT_MS: ms }, { migrate: probe });
  });

  then(/^the migrations should have been given a lock timeout of (\d+) ms$/, (ms: string) => {
    expect(failure).toBeUndefined();
    expect(lockTimeout).toBe(Number(ms));
  });

  then('the stubs should have run nothing', () => {
    expect(calls).toEqual([]);
  });

  when('I run it without CMS_DEPLOYMENT', async () => {
    await run('migrate', {}, { migrate: probe });
  });

  then(/^the stubs should have run "(.*)"$/, (list: string) => {
    expect(calls.join(', ')).toBe(list);
  });

  then('touching its object store should have failed', () => {
    expect(touchFailed).toBe(true);
  });

  // Spec 016: status and rollback, with the database work stubbed.
  let rollbackCalls: RollbackOptions[] = [];
  let commandMarker: string | null = null;

  given(/^a rollback command with a stubbed rollback on a database marked as "(.*)"$/, (name: string) => {
    reset();
    rollbackCalls = [];
    commandMarker = name === '' ? null : name;
    probe = rollbackCommand({
      deploymentOf: () => Promise.resolve(commandMarker),
      rollback: (_db, options) => {
        rollbackCalls.push(options);
        const report: RollbackReport = {
          from: '0013_x',
          to: '0011_apps',
          rolledBack: ['0013_x'],
          holdingData: [],
          dryRun: options.dryRun === true,
        };
        return Promise.resolve(report);
      },
    });
  });

  when(/^I run it with the arguments "(.*)"$/, async (line: string) => {
    await run('rollback', {}, { rollback: probe }, line.split(' ').filter((word) => word !== ''));
  });

  then(/^it should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(thrown).toBeInstanceOf(DbCommandError);
    expect(exitCodeOf(thrown)).toBe(Number(code));
    expect(failure).toContain(text);
  });

  then('the stubbed rollback should not have run', () => {
    expect(rollbackCalls).toEqual([]);
  });

  const describeOptions = (options: RollbackOptions): string =>
    [
      'to' in options.target ? `to ${options.target.to}` : `steps ${String(options.target.steps)}`,
      ...(options.allowDataLoss === true ? ['allow data loss'] : []),
      ...(options.dryRun === true ? ['dry run'] : []),
    ].join(', ');

  then(/^the stubbed rollback should have been asked for "(.*)"$/, (text: string) => {
    expect(failure).toBeUndefined();
    expect(rollbackCalls.map(describeOptions)).toEqual([text]);
  });

  given(
    /^a status command whose database is at "(.*)" with (\d+) of (\d+) applied, (\d+) unknown, pending "(.*)", marked as "(.*)"$/,
    (head: string, applied: string, known: string, unknown: string, pending: string, marker: string) => {
      reset();
      const status: MigrationStatus = {
        head,
        applied: Number(applied),
        known: Number(known),
        unknown: Number(unknown),
        pending: pending.split(',').map((tag) => tag.trim()).filter((tag) => tag !== ''),
      };
      probe = statusCommand({ status: () => Promise.resolve(status), deploymentOf: () => Promise.resolve(marker === '' ? null : marker) });
    },
  );

  when('I run the status command', async () => {
    await run('status', {}, { status: probe });
  });

  then(/^the report lines after the first should be "(.*)"$/, (lines: string) => {
    expect(failure).toBeUndefined();
    expect(report?.split('\n').slice(1).join(' | ')).toBe(lines);
  });

  let described: DbFailure | undefined;

  const failures: Record<string, () => unknown> = {
    'a data-loss refusal "x"': () => new DbCommandError('x', DB_EXIT.dataLoss),
    'a usage error "bad"': () => new DbCommandError('bad', DB_EXIT.usage),
    'a usage error "usage: db <a|b>"': () => new DbCommandError('usage: db <a|b>', DB_EXIT.usage),
    'a failed rollback "y"': () => new DbCommandError('y', DB_EXIT.failed),
    'a connection refused': () => Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
    'an error "boom"': () => new Error('boom'),
    'an irreversible refusal with manual steps': () =>
      new DbCommandError('0014_x is irreversible (lost); by hand: 1. restore; 2. delete the row', DB_EXIT.irreversible, 'manual steps for 0014_x:\n  1. restore\n  2. delete the row'),
    'a deployment refusal': () => new DbCommandError('confirm with --deployment test', DB_EXIT.deployment),
    'an unknown-migration refusal': () => new DbCommandError('migrated by a newer image', DB_EXIT.unknownMigration),
    'an error over two lines': () => new Error('relation "x" does not exist\n  LINE 1: DROP TABLE x'),
    'a refusal over two lines': () => new DbCommandError('first\nsecond', DB_EXIT.dataLoss),
    'the string "boom"': () => 'boom',
    // As node:fs/promises throws it when copy-export cannot write its bundle folder (Git Issue #152).
    'a file-system error': () =>
      Object.assign(new Error("EACCES: permission denied, mkdir '/srv/bundles/out'"), { code: 'EACCES', errno: -13, syscall: 'mkdir', path: '/srv/bundles/out' }),
  };

  when(/^"(.*)" fails with (.*)$/, (command: string, name: string) => {
    const make = failures[name];
    if (!make) throw new Error(`No failure "${name}"`);
    described = describeFailure(command, make(), { DATABASE_URL });
  });

  when(/^without database settings, "(.*)" fails with (.*)$/, (command: string, name: string) => {
    const make = failures[name];
    if (!make) throw new Error(`No failure "${name}"`);
    described = describeFailure(command, make(), {});
  });

  then(/^the failure line should be "(.*)" with exit code (\d+)$/, (line: string, code: string) => {
    expect({ line: described?.line, exitCode: described?.exitCode }).toEqual({ line, exitCode: Number(code) });
  });

  then('the failure should be exactly one line', () => {
    expect(described?.line.split(/\r?\n/)).toHaveLength(1);
  });

  then(/^stdout should get "(.*)"$/, (text: string) => {
    expect(described?.stdout).toBe(text.replace(/\\n/g, '\n'));
  });

  then('stdout should get nothing', () => {
    expect(described?.stdout).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'cli.service.feature'))], [steps]);
