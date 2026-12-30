import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createScratchDatabase, TEST_CONNECT_TIMEOUT_MS, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { contentItemBlobs, seedContentItems } from '@/features/content-items';
import { assertContentKey, iconPath, packManifestPath, type PackManifest } from '@/features/v2-format';
import { createLocalObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { BACKFILL_PACKS_LOCK, runExclusively } from '../backfill-packs';
import { backfillPacksCommand, runDbCommand } from '../cli';
import { createDatabase, type DatabaseHandle } from '../client';
import { markDeployment } from '../deployment';
import { DbCommandError, exitCodeOf } from '../exit-codes';
import { runMigrations } from '../migrate';
import { rollbackMigrations } from '../rollback';

jest.setTimeout(120_000);
const DROP_TIMEOUT_MS = 120_000;

interface PackRow {
  id: string;
  kind: string;
  storage_key: string;
  icon_storage_key: string | null;
  pack_bytes: number | null;
  pack_file_count: number | null;
  icon_bytes: number | null;
  icon_sha256: string | null;
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ScratchDatabase | undefined;
  let handle: DatabaseHandle | undefined;
  let folder = '';
  let uploadsDir = '';
  let contentDir = '';
  let content: ObjectStore;
  let report = '';
  let failure: string | undefined;
  let thrown: unknown;
  let holder: { release: () => void; done: Promise<unknown> } | undefined;

  afterEach(async () => {
    holder?.release();
    await holder?.done;
    holder = undefined;
    await handle?.close();
    await scratch?.drop();
    handle = undefined;
    scratch = undefined;
    if (folder !== '') rmSync(folder, { recursive: true, force: true });
    folder = '';
  }, DROP_TIMEOUT_MS);

  const db = () => {
    if (!handle) throw new Error('No database');
    return handle.db;
  };
  const packRows = async (): Promise<PackRow[]> =>
    (
      await db().execute(
        sql`select id, kind, storage_key, icon_storage_key, pack_bytes::int as pack_bytes, pack_file_count, icon_bytes, icon_sha256 from content_items order by id`,
      )
    ).rows as unknown as PackRow[];
  const filesUnder = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);

  given('a migrated database seeded with the content item fixtures, none extracted', async () => {
    scratch = await createScratchDatabase();
    handle = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    await runMigrations(db());
    await seedContentItems(db());
  });

  given('their stored ZIPs and icons in a local uploads folder, and an empty content store', () => {
    folder = mkdtempSync(path.join(tmpdir(), 'backfill-db-'));
    uploadsDir = path.join(folder, 'objects');
    contentDir = path.join(folder, 'content');
    createLocalObjectStore(uploadsDir, contentItemBlobs());
    content = createLocalObjectStore(contentDir, {}, { assertKey: assertContentKey });
  });

  given(/^the stored ZIP of the item ending in "(.*)" is gone$/, async (suffix: string) => {
    const row = (await packRows()).find((candidate) => candidate.id.endsWith(suffix));
    rmSync(path.join(uploadsDir, row?.storage_key ?? 'none'));
  });

  given(/^the database is marked as "(.*)"$/, async (name: string) => {
    if (name !== '') await markDeployment(db(), name);
  });

  given('another session holds the backfill-packs lock', async () => {
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let acquired = (): void => undefined;
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const done = runExclusively(db(), BACKFILL_PACKS_LOCK, async () => {
      acquired();
      await held;
    });
    holder = { release, done };
    await Promise.race([ready, done]);
  });

  when('that session releases the lock', async () => {
    holder?.release();
    expect(await holder?.done).toEqual({ locked: true, value: undefined });
    holder = undefined;
  });

  given('the schema is rolled back one migration', async () => {
    await rollbackMigrations(db(), { target: { steps: 1 }, allowDataLoss: true });
  });

  when(/^I run backfill-packs with the arguments "(.*?)"$/, async (line: string) => {
    failure = undefined;
    thrown = undefined;
    report = '';
    try {
      report = await runDbCommand('backfill-packs', {
        source: { DATABASE_URL: scratch?.url, OBJECT_STORE_DRIVER: 'local', OBJECT_STORE_DIR: uploadsDir },
        commands: { 'backfill-packs': backfillPacksCommand({ openContent: () => Promise.resolve(content) }) },
        args: line.split(' ').filter((word) => word !== ''),
      });
    } catch (error: unknown) {
      thrown = error;
      failure = error instanceof Error ? error.message : String(error);
    }
  });

  then('it should not have failed', () => {
    expect(failure).toBeUndefined();
  });

  then(/^it should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(thrown)).toBe(Number(code));
    expect(failure).toContain(text);
  });

  then(/^the report should mention "(.*)"$/, (text: string) => {
    expect(report).toContain(text);
  });

  then(/^the failure's report should mention "(.*)"$/, (text: string) => {
    expect(thrown).toBeInstanceOf(DbCommandError);
    expect((thrown as DbCommandError).details).toContain(text);
  });

  then('the content store should be empty', () => {
    expect(filesUnder(contentDir)).toEqual([]);
  });

  then('no row should have pack values', async () => {
    for (const row of await packRows()) expect([row.pack_bytes, row.pack_file_count, row.icon_bytes, row.icon_sha256]).toEqual([null, null, null, null]);
  });

  then("every row should record its stored manifest's total bytes and file count", async () => {
    for (const row of await packRows()) {
      const stored = await content.get(packManifestPath(row.id));
      const manifest = JSON.parse(Buffer.from(stored?.bytes ?? []).toString('utf8')) as PackManifest;
      expect({ id: row.id, bytes: row.pack_bytes, files: row.pack_file_count }).toEqual({ id: row.id, bytes: manifest.totalBytes, files: manifest.files.length });
    }
  });

  then("every language row should record its public icon's size and SHA-256", async () => {
    for (const row of await packRows()) {
      if (row.kind !== 'lang') {
        expect([row.icon_bytes, row.icon_sha256]).toEqual([null, null]);
        continue;
      }
      const icon = (await content.get(iconPath(row.id)))?.bytes ?? new Uint8Array();
      expect(icon.byteLength).toBeGreaterThan(0);
      expect({ bytes: row.icon_bytes, sha: row.icon_sha256 }).toEqual({ bytes: icon.byteLength, sha: createHash('sha256').update(icon).digest('hex') });
    }
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'backfill-packs.db.feature'))], [steps]);
