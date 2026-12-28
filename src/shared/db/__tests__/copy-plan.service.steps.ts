import { getTableName, isTable, sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import * as schema from '@/shared/db/schema';
import { featurePath } from '@test/support/test-app';
import { LEFT_BEHIND, MOVED_TABLES, createLanguageResolver } from '../copy/copy-plan';
import { createMemoryCopyTables, type Row } from '../copy/tables';

const schemaTables = (): string[] =>
  Object.values(schema)
    .filter((value) => isTable(value))
    .map((table) => getTableName(table))
    .sort();

const rowsOf = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ code: `l${String(i)}` }));

const steps: StepDefinitions = ({ given, when, then }) => {
  let tables: ReturnType<typeof createMemoryCopyTables>;
  let snapshotRows: Row[] = [];
  const parents = new Map<string, Row[]>();
  let innerLocked: boolean | undefined;

  then('every table of the schema should be in exactly one of the copy plan\'s lists', () => {
    const moved = MOVED_TABLES.map((table) => table.name);
    const behind = Object.keys(LEFT_BEHIND);
    expect(moved.filter((name) => behind.includes(name))).toEqual([]);
    expect([...moved, ...behind].sort()).toEqual(schemaTables());
  });

  then(/^the table "(.*)" should be left behind$/, (table: string) => {
    expect(Object.hasOwn(LEFT_BEHIND, table)).toBe(true);
    expect(MOVED_TABLES.some((moved) => moved.name === table)).toBe(false);
  });

  then('every moved table with a parent should come after that parent', () => {
    MOVED_TABLES.forEach((table, index) => {
      if (table.language !== null && 'parent' in table.language) {
        const parent = table.language.parent;
        expect(MOVED_TABLES.findIndex((other) => other.name === parent)).toBeLessThan(index);
      }
    });
  });

  then(/^the tables "(.*)" should be moved after "(.*)", with no language and no files$/, (tables: string, before: string) => {
    const names = MOVED_TABLES.map((table) => table.name);
    const last = Math.max(...before.split(', ').map((name) => names.indexOf(name)));
    for (const name of tables.split(', ')) {
      expect(LEFT_BEHIND[name]).toBeUndefined();
      expect(names.indexOf(name)).toBeGreaterThan(last);
      expect(MOVED_TABLES.find((table) => table.name === name)).toEqual({ name, language: null, files: [] });
    }
  });

  const movedAfter = (name: string, before: string): void => {
    const names = MOVED_TABLES.map((table) => table.name);
    expect(LEFT_BEHIND[name]).toBeUndefined();
    expect(names.indexOf(name)).toBeGreaterThan(Math.max(...before.split(', ').map((other) => names.indexOf(other))));
  };

  then(/^the table "(.*)" should be moved after "(.*)", its language in "(.*)", with no files$/, (name: string, before: string, column: string) => {
    movedAfter(name, before);
    expect(MOVED_TABLES.find((table) => table.name === name)).toMatchObject({ name, language: { column }, files: [] });
  });

  then(
    /^the table "(.*)" should be moved after "(.*)", its language in "(.*)", with the files "(.*)"$/,
    (name: string, before: string, column: string, files: string) => {
      movedAfter(name, before);
      expect(MOVED_TABLES.find((table) => table.name === name)).toMatchObject({ name, language: { column }, files: files.split(', ') });
    },
  );

  then(
    /^the table "(.*)" should be moved after "(.*)", its language from "(.*)" through "(.*)", with no files$/,
    (name: string, before: string, parent: string, via: string) => {
      movedAfter(name, before);
      expect(MOVED_TABLES.find((table) => table.name === name)).toEqual({ name, language: { parent, via }, files: [] });
    },
  );

  given(/^a "(.*)" row "(.*)" of language "(.*)"$/, (table: string, id: string, language: string) => {
    // Both language column names in use: `language_code` (the library) and `lang_code` (content items, manifests).
    parents.set(table, [{ id, language_code: language, lang_code: language }]);
  });

  then(/^the language of a "(.*)" row with (\w+) "(.*)" should be "(.*)"$/, (table: string, column: string, value: string, language: string) => {
    const resolver = createLanguageResolver();
    for (const [name, rows] of parents) resolver.remember(name, rows);
    expect(resolver.languageOf(table, { [column]: value }) ?? '-').toBe(language);
  });

  given('memory copy tables', () => {
    tables = createMemoryCopyTables();
  });

  when(/^a transaction inserts (\d+) "(.*)" rows and then fails$/, async (count: string, table: string) => {
    await expect(
      tables.transaction(async (tx) => {
        await tx.insert(table, rowsOf(Number(count)));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });

  when(/^a transaction inserts (\d+) "(.*)" rows$/, async (count: string, table: string) => {
    const result = await tables.transaction(async (tx) => {
      await tx.insert(table, rowsOf(Number(count)));
    });
    expect(result.locked).toBe(true);
  });

  then(/^the "(.*)" table should hold (\d+) rows$/, async (table: string, count: string) => {
    expect(await tables.count(table)).toBe(Number(count));
  });

  when('a transaction starts another transaction inside it', async () => {
    await tables.transaction(async () => {
      const inner = await tables.transaction(() => Promise.resolve());
      innerLocked = inner.locked;
    });
  });

  when(/^a snapshot reads the "(.*)" table$/, async (table: string) => {
    snapshotRows = await tables.snapshot((read) => read(table));
  });

  let sqlError: unknown;
  when('a snapshot runs a SQL statement', async () => {
    sqlError = undefined;
    try {
      await tables.snapshot((_read, inSnapshot) => inSnapshot.execute(sql`select 1`));
    } catch (thrown: unknown) {
      sqlError = thrown;
    }
  });

  then(/^it should fail naming "(.*)"$/, (text: string) => {
    expect((sqlError as Error).message).toContain(text);
  });

  then(/^the snapshot should have read (\d+) rows$/, (count: string) => {
    expect(snapshotRows).toHaveLength(Number(count));
  });

  then(/^the read log should show (\d+) reads? in snapshot (\d+)$/, (count: string, snapshot: string) => {
    expect(tables.reads).toEqual(Array.from({ length: Number(count) }, () => ({ table: 'languages', snapshot: Number(snapshot) })));
  });

  then('the inner transaction should report the lock as held', () => {
    expect(innerLocked).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-plan.service.feature'))], [steps]);
