import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { runDbCommand, type DbCommand } from '../cli';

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
    ran = false;
    note = undefined;
    touchFailed = false;
    report = undefined;
    failure = undefined;
  };

  const run = async (command: string, source: NodeJS.ProcessEnv, commands?: Record<string, DbCommand>): Promise<void> => {
    try {
      report = await runDbCommand(command, { source: { DATABASE_URL, ...source }, ...(commands ? { commands } : {}) });
    } catch (error: unknown) {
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

  then('touching its object store should have failed', () => {
    expect(touchFailed).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'cli.service.feature'))], [steps]);
