import path from 'node:path';
import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createScratchDatabase, TEST_CONNECT_TIMEOUT_MS, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { languagesTable } from '@/features/languages';
import { createPostgresRequirementsRepository } from '@/features/requirements';
import { assertContentKey } from '@/features/v2-format';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { createDatabase, type DatabaseHandle } from '../client';
import { MOVED_TABLES } from '../copy/copy-plan';
import { createPostgresCopyTables } from '../copy/tables.postgres';
import type { CopyTables, Row } from '../copy/tables';
import { runMigrations } from '../migrate';
import { confirmDeployment } from '../cli';
import { copyExportCommand, copyLoadCommand, copyVerifyCommand } from '../copy-commands';
import type { Stores } from '../copy/stores';
import { markDeployment } from '../deployment';
import { exitCodeOf } from '../exit-codes';
import { insertEveryMovedTable, SOURCE_API_BASE, sourceContentForRows, sourceUploadsForRows } from './copy-db-rows';
import { temporaryFolder } from './copy-fixtures';

jest.setTimeout(120_000);
const DROP_TIMEOUT_MS = 120_000;

const byJson = (rows: Row[]): string[] => rows.map((row) => JSON.stringify(row)).sort();

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ScratchDatabase | undefined;
  let handle: DatabaseHandle | undefined;
  let tables: CopyTables;
  let before = new Map<string, Row[]>();
  let holder: { release: () => void; done: Promise<unknown> } | undefined;
  let innerLocked: boolean | undefined;
  let snapshotReads: Row[][] = [];
  let zoneHandle: DatabaseHandle | undefined;
  let targetScratch: ScratchDatabase | undefined;
  let targetHandle: DatabaseHandle | undefined;
  let folder: { dir: string; remove: () => void } | undefined;
  let bundle = '';
  let output: string | undefined;
  let error: unknown;

  afterEach(async () => {
    folder?.remove();
    folder = undefined;
    await targetHandle?.close();
    await targetScratch?.drop();
    targetHandle = undefined;
    targetScratch = undefined;
    holder?.release();
    await holder?.done;
    holder = undefined;
    await zoneHandle?.close();
    zoneHandle = undefined;
    await handle?.close();
    await scratch?.drop();
    handle = undefined;
    scratch = undefined;
  }, DROP_TIMEOUT_MS);

  const db = () => {
    if (!handle) throw new Error('No database');
    return handle.db;
  };

  const maxSeq = async (table: string): Promise<number> => {
    const result = await db().execute<{ n: number }>(sql`select coalesce(max(seq), 0)::int as n from ${sql.identifier(table)}`);
    return result.rows[0]?.n ?? 0;
  };

  given('a migrated scratch database with a row in every moved table', async () => {
    scratch = await createScratchDatabase();
    handle = createDatabase({ url: scratch.url, poolMax: 3, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    await runMigrations(db());
    await insertEveryMovedTable(db());
    tables = createPostgresCopyTables(db());
  });

  then('every moved table should have read at least one row', () => {
    const empty = MOVED_TABLES.map((table) => table.name).filter((name) => (before.get(name) ?? []).length === 0);
    expect(empty).toEqual([]);
  });

  when('I read every moved table through the copy port', async () => {
    before = new Map();
    for (const table of MOVED_TABLES) before.set(table.name, await tables.read(table.name));
    expect([...before.values()].some((rows) => rows.length > 0)).toBe(true);
  });

  when('I empty the moved tables', async () => {
    const names = MOVED_TABLES.map((table) => sql.identifier(table.name));
    await db().execute(sql`truncate table ${sql.join(names, sql`, `)}`);
  });

  const writeBack = async (fail: boolean): Promise<void> => {
    await tables.transaction(async (tx) => {
      for (const table of MOVED_TABLES) {
        await tx.insert(table.name, before.get(table.name) ?? []);
        await tx.resetCounters(table.name);
      }
      if (fail) throw new Error('boom');
    });
  };

  when('I write the rows back in one copy transaction', () => writeBack(false));

  when('a copy transaction writes the rows and then fails', async () => {
    await expect(writeBack(true)).rejects.toThrow('boom');
  });

  then('every moved table should read back exactly as before', async () => {
    for (const table of MOVED_TABLES) expect(byJson(await tables.read(table.name))).toEqual(byJson(before.get(table.name) ?? []));
  });

  then('every moved table should be empty', async () => {
    for (const table of MOVED_TABLES) expect(await tables.count(table.name)).toBe(0);
  });

  then('a new content item should get a seq above every copied one', async () => {
    const copied = await maxSeq('content_items');
    await db().execute(sql`insert into content_items (id, kind, engine_slug, book_slug, lang_code, version, status, filename, size, storage_key, version_notes, created_at)
      values ('new-item', 'engine', 'zzz', '', '', 1, 'development', 'z.zip', 1, 'zips/z.zip', '', now())`);
    const result = await db().execute<{ seq: number }>(sql`select seq::int as seq from content_items where id = 'new-item'`);
    expect(result.rows[0]?.seq).toBeGreaterThan(copied);
  });

  then('a new gameplay document version should get a seq above every copied one', async () => {
    const copied = await maxSeq('app_content_versions');
    await db().execute(sql`insert into app_content_versions (id, content_id, app_id, schema_id, schema_version, data, has_references, source, created_at, created_by)
      values ('acv-2', 'ac-1', 'app-1', 's-1', '1.0.0', '{}', false, 'editor', now(), 'editor@example.org')`);
    const result = await db().execute<{ seq: number }>(sql`select seq from app_content_versions where id = 'acv-2'`);
    expect(result.rows[0]?.seq).toBeGreaterThan(copied);
  });

  const language = (code: string) => ({
    code,
    tagId: code,
    displayName: code,
    displayNameNative: code,
    languageInEnglishName: code,
    description: '',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
  });

  when(
    /^a copy snapshot reads "(.*)", another session adds a language, and the snapshot reads "(.*)" again$/,
    async (first: string, second: string) => {
      snapshotReads = await tables.snapshot(async (read) => {
        const before = await read(first);
        // Another pool connection: committed at once, outside the snapshot.
        await db().insert(languagesTable).values(language('zz-snapshot'));
        return [before, await read(second)];
      });
    },
  );

  then('both reads in the snapshot should hold the same rows', () => {
    expect(byJson(snapshotReads[1] ?? [])).toEqual(byJson(snapshotReads[0] ?? []));
  });

  then('a read after the snapshot should hold one row more', async () => {
    expect(await tables.read('languages')).toHaveLength((snapshotReads[0]?.length ?? 0) + 1);
  });

  given(/^the database's default time zone is "(.*)"$/, async (zone: string) => {
    if (!scratch) throw new Error('No database');
    // ALTER DATABASE takes no bind parameter: the zone is a test constant, checked to be a plain zone name.
    if (!/^[A-Za-z_]+\/[A-Za-z_]+$/.test(zone)) throw new Error(`not a zone name: ${zone}`);
    await db().execute(sql`alter database ${sql.identifier(scratch.name)} set timezone to ${sql.raw(`'${zone}'`)}`);
    // New connections take the database's default: read through a fresh pool.
    zoneHandle = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    const shown = await zoneHandle.db.execute<{ zone: string }>(sql`select current_setting('TimeZone') as zone`);
    expect(shown.rows[0]?.zone).toBe(zone);
    tables = createPostgresCopyTables(zoneHandle.db);
  });

  then(/^every "(.*)" value read from "(.*)" should end in "(.*)"$/, (column: string, table: string, suffix: string) => {
    const rows = before.get(table) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(`${String(row[column])}|`).toContain(`${suffix}|`);
  });

  const targetDb = () => {
    if (!targetHandle) throw new Error('No target database');
    return targetHandle.db;
  };

  given(/^the source database is marked "(.*)"$/, (deployment: string) => markDeployment(db(), deployment));

  given(/^a second migrated scratch database marked "(.*)" is the target$/, async (deployment: string) => {
    targetScratch = await createScratchDatabase();
    targetHandle = createDatabase({ url: targetScratch.url, poolMax: 3, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    await runMigrations(targetDb());
    await markDeployment(targetDb(), deployment);
    folder = temporaryFolder();
    bundle = path.join(folder.dir, 'bundle');
  });

  /** Each side's stores: memory objects, described as the GCS buckets their settings would name. */
  const sides = {
    source: {
      uploads: sourceUploadsForRows(),
      content: sourceContentForRows(),
      stores: { uploads: { driver: 'gcs', name: 'cms-test-files' }, content: { driver: 'gcs', name: 'cms-test-content' } } satisfies Stores,
    },
    target: {
      uploads: createMemoryObjectStore(),
      content: createMemoryObjectStore({}, { assertKey: assertContentKey }),
      stores: { uploads: { driver: 'gcs', name: 'cms-prod-files' }, content: { driver: 'gcs', name: 'cms-prod-content' } } satisfies Stores,
    },
  };
  const commands = { 'copy-export': copyExportCommand, 'copy-load': copyLoadCommand, 'copy-verify': copyVerifyCommand };

  const run = async (command: keyof typeof commands, where: 'source' | 'target', line: string, env: NodeJS.ProcessEnv): Promise<void> => {
    output = undefined;
    error = undefined;
    const side = sides[where];
    try {
      // The real Postgres tables, migration status and deployment marker; only the stores are stand-ins.
      output = await commands[command]({
        confirm: confirmDeployment,
        openContent: () => Promise.resolve(side.content),
        storesOf: () => side.stores,
        now: () => new Date('2026-12-14T09:00:00.000Z'),
      }).run({
        db: where === 'source' ? db() : targetDb(),
        objects: side.uploads,
        env,
        args: line.replaceAll('{bundle}', bundle).split(' ').filter((word) => word !== ''),
      });
    } catch (thrown: unknown) {
      error = thrown;
    }
  };

  when(/^I run "(copy-export|copy-load|copy-verify)" on the (source|target) with "([^"]*)"$/, (command: keyof typeof commands, where: 'source' | 'target', line: string) =>
    run(command, where, line, {}),
  );

  // The target's settings naming PUBLIC_API_BASE (Git Issue #105, review nits).
  when(
    /^I run "(copy-export|copy-load|copy-verify)" on the (source|target) with "([^"]*)" and PUBLIC_API_BASE "([^"]*)"$/,
    (command: keyof typeof commands, where: 'source' | 'target', line: string, base: string) => run(command, where, line, { PUBLIC_API_BASE: base }),
  );

  then(/^the command should report "(.*)"$/, (text: string) => {
    expect(error).toBeUndefined();
    expect(output).toContain(text);
  });

  then(/^the command should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then(/^every moved table on the target should read as on the source, the API base moved to "(.*)"$/, async (base: string) => {
    const target = createPostgresCopyTables(targetDb());
    for (const table of MOVED_TABLES) {
      const source = await tables.read(table.name);
      expect(source.length).toBeGreaterThan(0);
      const expected = table.name === 'app_content_versions' ? (JSON.parse(JSON.stringify(source).replaceAll(`"${SOURCE_API_BASE}/api/`, `"${base}/api/`)) as Row[]) : source;
      expect(`${table.name}: ${byJson(await target.read(table.name)).join('\n')}`).toBe(`${table.name}: ${byJson(expected).join('\n')}`);
    }
  });

  then(/^the target's "(.*)" resolved document should hold "(.*)" at "(.*)"$/, async (id: string, value: string, pointer: string) => {
    const row = (await createPostgresCopyTables(targetDb()).read('app_content_versions')).find((entry) => entry['id'] === id);
    let node: unknown = row?.['resolved'];
    for (const segment of pointer.split('/').slice(1)) node = (node as Record<string, unknown> | undefined)?.[segment];
    expect(node).toBe(value);
  });

  then(/^the target's active requirement version of the engine "(.*)" should be revision (\d+), as on the source$/, async (engineSlug: string, revision: string) => {
    const scope = { engineSlug, coreSlug: '' };
    const onSource = await createPostgresRequirementsRepository(db()).listActivations(scope);
    const onTarget = await createPostgresRequirementsRepository(targetDb()).listActivations(scope);
    expect(onTarget[0]?.revision).toBe(Number(revision));
    expect(onTarget.map((activation) => activation.id)).toEqual(onSource.map((activation) => activation.id));
  });

  then('a new requirement activation on the target should get a seq above every copied one', async () => {
    const copied = await targetDb().execute<{ n: number }>(sql`select coalesce(max(seq), 0)::int as n from requirement_activations`);
    await targetDb().execute(sql`insert into requirement_activations (id, engine_slug, core_slug, version_id, revision, previous_revision, activated_at, activated_by)
      values ('ra-new', 'ftm', '', 'rv1', 1, 2, now(), 'editor@example.org')`);
    const added = await targetDb().execute<{ seq: number }>(sql`select seq from requirement_activations where id = 'ra-new'`);
    expect(added.rows[0]?.seq).toBeGreaterThan(copied.rows[0]?.n ?? 0);
  });

  given('another session holds the copy-load lock', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let acquired = (): void => undefined;
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const done = tables.transaction(async () => {
      acquired();
      await held;
    });
    holder = { release, done };
    await Promise.race([ready, done]);
  });

  when('I start a copy transaction', async () => {
    innerLocked = (await tables.transaction(() => Promise.resolve())).locked;
  });

  then('it should report the lock as held', () => {
    expect(innerLocked).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy.db.feature'))], [steps]);
