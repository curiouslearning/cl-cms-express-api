import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createScratchDatabase, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { seedContentItems } from '@/features/content-items';
import { languagesTable } from '@/features/languages';
import { createDatabase, type DatabaseHandle } from '../client';
import { MOVED_TABLES } from '../copy/copy-plan';
import { createPostgresCopyTables } from '../copy/tables.postgres';
import type { CopyTables, Row } from '../copy/tables';
import { runMigrations } from '../migrate';

jest.setTimeout(120_000);
const DROP_TIMEOUT_MS = 30_000;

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

  afterEach(async () => {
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

  given('a migrated scratch database with the content item fixtures and a gameplay document version', async () => {
    scratch = await createScratchDatabase();
    handle = createDatabase({ url: scratch.url, poolMax: 3, idleMs: 1_000, connectTimeoutMs: 5_000 });
    await runMigrations(db());
    await seedContentItems(db());
    await db().execute(sql`insert into app_content_versions (id, content_id, app_id, schema_id, schema_version, data, has_references, source, created_at, created_by)
      values ('acv-1', 'ac-1', 'app-1', 's-1', '1.0.0', '{"levels":[1,2]}', false, 'editor', '2026-12-01T10:00:00.123Z', 'editor@example.org')`);
    tables = createPostgresCopyTables(db());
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
    zoneHandle = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: 5_000 });
    const shown = await zoneHandle.db.execute<{ zone: string }>(sql`select current_setting('TimeZone') as zone`);
    expect(shown.rows[0]?.zone).toBe(zone);
    tables = createPostgresCopyTables(zoneHandle.db);
  });

  then(/^every "(.*)" value read from "(.*)" should end in "(.*)"$/, (column: string, table: string, suffix: string) => {
    const rows = before.get(table) ?? [];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(`${String(row[column])}|`).toContain(`${suffix}|`);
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
