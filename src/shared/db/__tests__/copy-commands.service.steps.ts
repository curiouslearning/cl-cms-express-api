import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { DB_COMMANDS, confirmDeployment } from '../cli';
import type { CopyTables } from '../copy/tables';
import type { Database } from '../client';
import {
  copyExportCommand,
  copyLoadCommand,
  copyVerifyCommand,
  parseCopyExportArgs,
  parseCopyLoadArgs,
  parseCopyVerifyArgs,
  type CopyCommandDeps,
} from '../copy-commands';
import { MOVED_TABLES } from '../copy/copy-plan';
import { exitCodeOf } from '../exit-codes';
import type { MigrationStatus } from '../rollback';
import { emptyEnvironment, sourceEnvironment, temporaryFolder, type Environment } from './copy-fixtures';

const words = (line: string): string[] => line.split(' ').filter((word) => word !== '');

const statusAt = (head: string): MigrationStatus => {
  if (head === 'unknown') return { head: 'unknown', applied: 35, known: 34, pending: [], unknown: 1 };
  if (head === 'pending') return { head: '0032_language_apps', applied: 33, known: 34, pending: ['0033_ui_texts'], unknown: 0 };
  return { head, applied: 34, known: 34, pending: [], unknown: 0 };
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let flags: string | undefined;
  let error: unknown;
  let folder: { dir: string; remove: () => void } | undefined;
  let bundle: string;
  const databases = new Map<string, { env: Environment; marker: string | null; head: string }>();
  let output: string | undefined;

  afterEach(() => {
    folder?.remove();
    folder = undefined;
  });

  when(/^I parse the "(.*)" arguments "(.*)"$/, (command: string, line: string) => {
    flags = undefined;
    error = undefined;
    try {
      if (command === 'copy-export') {
        const parsed = parseCopyExportArgs(words(line));
        flags = `out ${parsed.out}, exclude ${parsed.excludeLanguages.length > 0 ? parsed.excludeLanguages.join(' ') : '-'}, allow missing ${parsed.allowMissing ? 'yes' : 'no'}, api base ${parsed.apiBase ?? '-'}`;
      } else if (command === 'copy-load') {
        const parsed = parseCopyLoadArgs(words(line));
        flags = `bundle ${parsed.bundle}, apply ${parsed.apply ? 'yes' : 'no'}, deployment ${parsed.deployment ?? '-'}, buckets ${parsed.buckets.uploads ?? '-'} ${parsed.buckets.content ?? '-'}, api base ${parsed.apiBase ?? '-'}`;
      } else {
        const parsed = parseCopyVerifyArgs(words(line));
        flags = `bundle ${parsed.bundle}, api base ${parsed.apiBase ?? '-'}`;
      }
    } catch (thrown: unknown) {
      error = thrown;
    }
  });

  then(/^the parsed flags should be "(.*)"$/, (text: string) => {
    expect(error).toBeUndefined();
    expect(flags).toBe(text);
  });

  then(/^parsing should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then(/^parsing should fail naming "(.*)"$/, (text: string) => {
    expect((error as Error).message).toContain(text);
  });

  then(/^the parse failure should not mention "(.*)"$/, (text: string) => {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(text);
  });

  then(/^the db commands "(.*)" should exist, not local-only, with the object store$/, (names: string) => {
    for (const name of names.split(', ')) {
      expect(DB_COMMANDS[name]).toMatchObject({ local: false, objects: true });
    }
  });

  given(
    /^a source database marked "(.*)" at head "(.*)" and an empty target marked "(.*)" at the same head$/,
    (sourceMarker: string, head: string, targetMarker: string) => {
      folder = temporaryFolder();
      bundle = path.join(folder.dir, 'bundle');
      databases.clear();
      factReads.length = 0;
      databases.set('source', { env: sourceEnvironment(), marker: sourceMarker, head });
      // "none": an unmarked target (never migrated, or migrated without CMS_DEPLOYMENT).
      databases.set('target', { env: emptyEnvironment(), marker: targetMarker === 'none' ? null : targetMarker, head });
    },
  );

  /** The databases are stand-ins: every dependency that would touch one is injected. */
  const fakeDb = (name: string, inSnapshot = false): Database => ({ name, inSnapshot }) as unknown as Database;
  type Fake = { name: string; inSnapshot: boolean };
  const of = (db: Pick<Database, 'execute'>): { env: Environment; marker: string | null; head: string } => {
    const entry = databases.get((db as unknown as Fake).name);
    if (!entry) throw new Error('unknown database');
    return entry;
  };
  /** What read the head and the marker: `<what> <database> <in or outside the snapshot>`. */
  const factReads: string[] = [];
  const recordRead = (what: string, db: Pick<Database, 'execute'>): void => {
    const fake = db as unknown as Fake;
    factReads.push(`${what} ${fake.name} ${fake.inSnapshot ? 'inside' : 'outside'}`);
  };
  /** The memory tables, their snapshot handing the work a stand-in for the snapshot's SQL executor. */
  const tablesOf = (db: Database): CopyTables => {
    const tables = of(db).env.tables;
    const name = (db as unknown as Fake).name;
    return { ...tables, snapshot: (work) => tables.snapshot((read) => work(read, fakeDb(name, true))) };
  };
  const deps: CopyCommandDeps = {
    tablesFor: tablesOf,
    status: (db) => {
      recordRead('head', db);
      return Promise.resolve(statusAt(of(db).head));
    },
    deploymentOf: (db) => {
      recordRead('marker', db);
      return Promise.resolve(of(db).marker);
    },
    confirm: confirmDeployment,
    now: () => new Date('2026-12-11T09:00:00.000Z'),
  };
  const commands = { 'copy-export': copyExportCommand, 'copy-load': copyLoadCommand, 'copy-verify': copyVerifyCommand };

  const run = async (command: keyof typeof commands, where: string, line: string, env: NodeJS.ProcessEnv): Promise<void> => {
    output = undefined;
    error = undefined;
    const entry = databases.get(where);
    if (!entry) throw new Error('no database');
    try {
      output = await commands[command]({ ...deps, openContent: () => Promise.resolve(entry.env.content), storesOf: () => entry.env.stores }).run({
        db: fakeDb(where),
        objects: entry.env.uploads,
        env,
        args: words(line.replaceAll('{bundle}', bundle)),
      });
    } catch (thrown: unknown) {
      error = thrown;
    }
  };

  when(/^I run "(copy-export|copy-load|copy-verify)" on the (source|target) with "([^"]*)"$/, (command: keyof typeof commands, where: string, line: string) =>
    run(command, where, line, {}),
  );

  when(
    /^I run "(copy-export|copy-load|copy-verify)" on the (source|target) with "([^"]*)" and PUBLIC_API_BASE "([^"]*)"$/,
    (command: keyof typeof commands, where: string, line: string, base: string) => run(command, where, line, { PUBLIC_API_BASE: base }),
  );

  then("the source's schema head and deployment marker should have been read inside the read snapshot", () => {
    expect(factReads.filter((entry) => entry.includes(' source '))).toEqual(['head source inside', 'marker source inside']);
  });

  when(/^the target uploads store loses "(.*)"$/, async (key: string) => {
    await databases.get('target')?.env.uploads.delete(key);
  });

  then(/^the command should report "(.*)"$/, (text: string) => {
    expect(error).toBeUndefined();
    expect(output).toContain(text);
  });

  then('the target should hold no row', async () => {
    const target = databases.get('target');
    for (const table of MOVED_TABLES) expect(await target?.env.tables.count(table.name)).toBe(0);
  });

  then(/^the command should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then(/^the failure details should say "(.*)"$/, (text: string) => {
    expect((error as Error & { details?: string }).details).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-commands.service.feature'))], [steps]);
