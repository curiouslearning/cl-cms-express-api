import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { MIGRATIONS_FOLDER } from '../migrate';
import { checkMigrations, DOWN_FOLDER, parseDown, readDown, readJournal, type DownGuard, type DownMigration } from '../migrations';
import * as schema from '../schema';

/** Gherkin text → file text: `\n` is a line break and `\"` a quote (whether or not the table already unescaped them). */
const unescape = (text: string): string => text.replace(/\\n/g, '\n').replace(/\\"/g, '"');

const describeGuard = (guard: DownGuard): string =>
  guard.kind === 'table'
    ? `table ${guard.table}`
    : `column ${guard.table}.${guard.column}${guard.default === undefined ? '' : ` default ${guard.default}`}`;

/** drizzle-kit's snapshot, as far as these steps read it: its own type does not resolve here (it needs another zod). */
interface SchemaSnapshot {
  tables: Record<string, unknown>;
}
const snapshotOfSchemaCode = (): SchemaSnapshot => (generateDrizzleJson as (tables: object) => SchemaSnapshot)(schema);

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let folder: string | undefined;
  let problems: string[] = [];
  let down: DownMigration | undefined;
  let failure: string | undefined;
  let generated: string[] = [];

  afterEach(() => {
    if (folder) rmSync(folder, { recursive: true, force: true });
    folder = undefined;
    down = undefined;
    failure = undefined;
    problems = [];
  });

  const scratch = (): string => {
    if (!folder) throw new Error('No migrations folder');
    return folder;
  };

  const snapshotFile = (tag: string): string => path.join(scratch(), 'meta', `${tag.split('_')[0] ?? ''}_snapshot.json`);
  const writeSnapshot = (tag: string, id: string, prevId: string): void => {
    writeFileSync(snapshotFile(tag), JSON.stringify({ id, prevId }));
  };

  given(/^a migrations folder with the migrations "(.*)"$/, (list: string) => {
    folder = mkdtempSync(path.join(tmpdir(), 'cl-migrations-'));
    mkdirSync(path.join(folder, 'meta'));
    mkdirSync(path.join(folder, DOWN_FOLDER));
    const entries = list.split(',').map((tag, idx) => ({ idx, version: '7', when: 1_000 + idx, tag: tag.trim(), breakpoints: true }));
    writeFileSync(path.join(folder, 'meta/_journal.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries }));
    for (const [index, entry] of entries.entries()) {
      writeFileSync(path.join(folder, `${entry.tag}.sql`), `CREATE TABLE "${entry.tag}" (id integer);`);
      writeSnapshot(entry.tag, `s${String(index)}`, `s${String(index - 1)}`);
    }
  });

  given(/^every migration of that folder has a down$/, () => {
    for (const { tag } of readJournal(scratch())) writeFileSync(path.join(scratch(), DOWN_FOLDER, `${tag}.sql`), 'SELECT 1;');
  });

  // One step for every change: an outline binds each of its steps once, by its first example.
  and(/^the (idx|when|previous snapshot|snapshot) of "(.*)" is "(.*)"$/, (what: string, tag: string, value: string) => {
    if (what === 'snapshot') rmSync(snapshotFile(tag));
    else if (what === 'previous snapshot') writeSnapshot(tag, 'other', value);
    else {
      const file = path.join(scratch(), 'meta/_journal.json');
      const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: Record<string, unknown>[] };
      for (const entry of journal.entries) if (entry['tag'] === tag) entry[what] = Number(value);
      writeFileSync(file, JSON.stringify(journal));
    }
  });

  and(/^the down of "(.*?)" is "([\s\S]*)"$/, (tag: string, text: string) => {
    writeFileSync(path.join(scratch(), DOWN_FOLDER, `${tag}.sql`), unescape(text));
  });

  when('the committed migrations folder is checked', () => {
    problems = checkMigrations(MIGRATIONS_FOLDER);
  });

  // What `drizzle-kit generate` does: the snapshot of the schema code against the one the last migration left.
  when("the schema code is compared with the last migration's snapshot", async () => {
    const last = readJournal(MIGRATIONS_FOLDER).at(-1)?.tag.split('_')[0] ?? '';
    const snapshot = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, 'meta', `${last}_snapshot.json`), 'utf8')) as SchemaSnapshot;
    generated = await generateMigration(snapshot, snapshotOfSchemaCode());
  });

  then('no SQL statement should be generated', () => {
    expect(generated).toEqual([]);
  });

  and(/^the schema code should still define the tables "(.*)"$/, (names: string) => {
    expect(Object.keys(snapshotOfSchemaCode().tables)).toEqual(expect.arrayContaining(names.split(', ').map((name) => `public.${name}`)));
  });

  when('that folder is checked', () => {
    problems = checkMigrations(scratch());
  });

  then('there should be no problems', () => {
    expect(problems).toEqual([]);
  });

  then(/^the problems should be "(.*)"$/, (expected: string) => {
    expect(problems).toEqual([expected]);
  });

  and('every committed migration should have a reversible down', () => {
    // A guard is needed for what a down destroys, which checkMigrations checks ("no problems" above). A down that
    // destroys nothing needs none: 0035's only moves a column default back (Git Issue #73).
    for (const { tag } of readJournal(MIGRATIONS_FOLDER)) {
      expect({ tag, kind: readDown(MIGRATIONS_FOLDER, tag)?.kind }).toEqual({ tag, kind: 'reversible' });
    }
  });

  const read = (from: string, tag: string): void => {
    try {
      down = readDown(from, tag);
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
  };

  when(/^the down "(.*)" is read from the committed migrations folder$/, (tag: string) => {
    read(MIGRATIONS_FOLDER, tag);
  });

  when(/^the down "(.*)" is read from that folder$/, (tag: string) => {
    read(scratch(), tag);
  });

  when(/^the down "(.*?)" with the text "([\s\S]*)" is parsed$/, (tag: string, text: string) => {
    const parsed = parseDown(tag, unescape(text));
    expect(parsed.problems).toEqual([]);
    down = parsed.down;
  });

  then(/^it should be reversible with (\d+) statements$/, (count: string) => {
    expect(down?.kind).toBe('reversible');
    expect(down?.kind === 'reversible' ? down.statements.length : -1).toBe(Number(count));
  });

  and(/^its guards should be "(.*)"$/, (list: string) => {
    expect(down?.kind === 'reversible' ? down.guards.map(describeGuard).join(', ') : '').toBe(list);
  });

  then(/^it should be irreversible because "(.*)"$/, (reason: string) => {
    expect(down?.kind === 'irreversible' ? down.reason : undefined).toBe(reason);
  });

  and(/^its manual steps should be "(.*)"$/, (list: string) => {
    expect(down?.kind === 'irreversible' ? down.manualSteps.join(' | ') : undefined).toBe(list);
  });

  then(/^reading should fail with "(.*)"$/, (text: string) => {
    expect(failure).toContain(text);
  });

  then('there should be no down', () => {
    expect(failure).toBeUndefined();
    expect(down).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'migrations.service.feature'))], [steps]);
