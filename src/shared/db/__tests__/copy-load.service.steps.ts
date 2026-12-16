import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { readBundleFile, readManifest, readTableRows, tableFilePath, type BundleManifest } from '../copy/bundle';
import { MOVED_TABLES } from '../copy/copy-plan';
import { exportContent } from '../copy/export';
import { formatLoadReport, loadContent, type LoadReport } from '../copy/load';
import type { CopyTables, createMemoryCopyTables, Row } from '../copy/tables';
import { confirmDeployment } from '../cli';
import { exitCodeOf } from '../exit-codes';
import type { ObjectStore } from '@/shared/storage/object-store';
import type { BucketFlags, Stores } from '../copy/stores';
import { SOURCE_API_BASE, TARGET_API_BASE, allKeys, emptyEnvironment, PACK_CACHE, sourceEnvironment, TARGET_BUCKETS, TARGET_STORES, temporaryFolder, type Environment } from './copy-fixtures';

const steps: StepDefinitions = ({ given, when, then }) => {
  let folder: { dir: string; remove: () => void } | undefined;
  let bundle: string;
  let manifest: BundleManifest;
  let target: Environment;
  let memory: ReturnType<typeof createMemoryCopyTables>;
  let failOn: string | undefined;
  let lockHeld: boolean;
  let marker: string | null;
  let head: string;
  let report: LoadReport | undefined;
  let stores: Stores;
  let apiBase: string | undefined;
  let settingsApiBase: string | undefined;
  /** What happened, in order: `put <store> <key>`, `transaction start`, `transaction end` (finding (f)). */
  let events: string[] = [];
  let failPutOf: string | undefined;
  let meanwhile: { key: string; bytes: Uint8Array; contentType?: string } | undefined;
  let error: unknown;

  /** The target's tables, with a switchable insert failure and a lock another run can hold. */
  const targetTables = (): CopyTables => ({
    read: (table) => memory.read(table),
    snapshot: (work) => memory.snapshot(work),
    count: (table) => memory.count(table),
    transaction: (work) =>
      lockHeld
        ? Promise.resolve({ locked: false })
        : memory.transaction(async (tx) => {
            events.push('transaction start');
            try {
              return await work({
              ...tx,
              insert: async (table, rows) => {
                if (table === failOn) throw new Error(`insert into ${table} failed`);
                await tx.insert(table, rows);
              },
              });
            } finally {
              events.push('transaction end');
            }
          }),
  });

  /** A target store that records its puts, can fail one, and can have another writer put a key first. */
  const watched = (name: string, store: ObjectStore): ObjectStore => ({
    ...store,
    putBytes: async (key, bytes, contentType, options) => {
      events.push(`put ${name} ${key}`);
      if (key === failPutOf) throw new Error(`the bucket refused ${key}`);
      if (meanwhile?.key === key) {
        await store.putBytes(key, meanwhile.bytes, meanwhile.contentType ?? contentType);
        meanwhile = undefined;
      }
      return store.putBytes(key, bytes, contentType, options);
    },
  });

  const exportBundle = async (deployment: string | null, at: string, olderVersionBase?: string, sourceStores?: Stores): Promise<void> => {
    folder?.remove();
    folder = temporaryFolder();
    bundle = path.join(folder.dir, 'bundle');
    const source = sourceEnvironment(olderVersionBase === undefined ? {} : { olderVersionBase });
    await exportContent({
      ...source,
      stores: sourceStores ?? source.stores,
      outDir: bundle,
      excludeLanguages: [],
      allowMissing: false,
      apiBase: SOURCE_API_BASE,
      source: { deployment, head: at },
      now: () => new Date('2026-12-11T09:00:00.000Z'),
    });
    manifest = await readManifest(bundle);
  };

  given(/^a bundle exported from the source deployment "(.*)" at head "(.*)"$/, async (deployment: string, at: string) => {
    await exportBundle(deployment, at);
    return () => {
      folder?.remove();
    };
  });

  given('a bundle exported from a source that also holds an older version of "ac-fr"', () => exportBundle('test', '0033_ui_texts', SOURCE_API_BASE));

  given(/^an empty target at head "(.*)" marked as the deployment "(.*)"$/, (at: string, deployment: string) => {
    target = emptyEnvironment();
    memory = target.tables;
    failOn = undefined;
    failPutOf = undefined;
    meanwhile = undefined;
    events = [];
    lockHeld = false;
    marker = deployment;
    head = at;
    stores = TARGET_STORES;
    apiBase = TARGET_API_BASE;
    settingsApiBase = undefined;
  });

  given('the bundle was exported from an unmarked database', () => exportBundle(null, '0033_ui_texts'));

  given('the bundle was exported from local folders', () =>
    exportBundle('test', '0033_ui_texts', undefined, { uploads: { driver: 'local', name: 'test/objects' }, content: { driver: 'local', name: 'test/content' } }),
  );

  given(/^the target's settings name the API base "([^"]*)"$/, (base: string) => {
    settingsApiBase = base;
  });

  given(/^the target's API base is "([^"]*)"$/, (base: string) => {
    apiBase = base;
  });

  given('the target has no API base', () => {
    apiBase = undefined;
  });

  given(/^the target's stores are "(.*)"$/, (text: string) => {
    const [uploads, content] = text.split(', ').map((entry) => {
      const [driver, name] = entry.split(' ');
      return { driver: driver === 'gcs' ? ('gcs' as const) : ('local' as const), name: name ?? '' };
    });
    if (!uploads || !content) throw new Error(`two stores expected: ${text}`);
    stores = { uploads, content };
  });

  given(/^the target's "(.*)" table holds a row$/, async (table: string) => {
    const result = await memory.transaction((tx) => tx.insert(table, [{ id: 'already-there' }]));
    expect(result.locked).toBe(true);
  });

  given(/^the bundle's "(.*)" table file is changed$/, (table: string) => {
    writeFileSync(tableFilePath(bundle, table), '[]');
  });

  given(/^the target is at head "(.*)"$/, (at: string) => {
    head = at;
  });

  given(/^the target is marked as the deployment "(.*)"$/, (deployment: string) => {
    marker = deployment;
  });

  given('the target is not marked', () => {
    marker = null;
  });

  given(/^the target uploads store already holds "([^"]*)" as in the bundle$/, async (key: string) => {
    await target.uploads.putBytes(key, await readBundleFile(bundle, 'uploads', key), 'audio/mpeg');
  });

  given(/^the target uploads store already holds "([^"]*)" with the same bytes and the content type "([^"]*)"$/, async (key: string, type: string) => {
    await target.uploads.putBytes(key, await readBundleFile(bundle, 'uploads', key), type);
  });

  given(/^the target content store already holds "([^"]*)" with the same bytes and the Cache-Control "([^"]*)"$/, async (key: string, cacheControl: string) => {
    await target.content.putBytes(key, await readBundleFile(bundle, 'content', key), 'image/png', { cacheControl });
  });

  given(/^the target content store already holds "([^"]*)" with the same bytes and no Cache-Control$/, async (key: string) => {
    await target.content.putBytes(key, await readBundleFile(bundle, 'content', key), 'image/png');
  });

  given(/^another writer puts the same bytes with the content type "([^"]*)" at "([^"]*)" just before the load writes it$/, async (type: string, key: string) => {
    meanwhile = { key, bytes: await readBundleFile(bundle, 'uploads', key), contentType: type };
  });

  given(/^the target uploads store holds "(.*)" with other bytes$/, async (key: string) => {
    await target.uploads.putBytes(key, new TextEncoder().encode('different'), 'audio/mpeg');
  });

  given(/^the target fails when inserting into "(.*)"$/, (table: string) => {
    failOn = table;
  });

  given("another load holds the target's lock", () => {
    lockHeld = true;
  });

  /** "--uploads-bucket a --content-bucket b" → the bucket flags. */
  const bucketFlags = (text: string): BucketFlags => {
    const words = text.split(' ').filter((word) => word !== '');
    const flags: BucketFlags = {};
    for (let i = 0; i < words.length; i += 2) {
      if (words[i] === '--uploads-bucket') flags.uploads = words[i + 1] ?? '';
      else if (words[i] === '--content-bucket') flags.content = words[i + 1] ?? '';
      else throw new Error(`not a bucket flag: ${String(words[i])}`);
    }
    return flags;
  };

  const load = async (apply: boolean, deployment: string | undefined, buckets: BucketFlags = TARGET_BUCKETS): Promise<void> => {
    report = undefined;
    error = undefined;
    try {
      report = await loadContent({
        bundleDir: bundle,
        target: {
          tables: targetTables(),
          uploads: watched('uploads', target.uploads),
          content: watched('content', target.content),
          stores,
          apiBase,
          settingsApiBase,
          deployment: marker,
          head,
        },
        buckets,
        ...(deployment !== undefined ? { deployment } : {}),
        confirm: confirmDeployment,
        apply,
      });
    } catch (thrown: unknown) {
      error = thrown;
    }
  };

  const flag = (given: string): string | undefined => (given === '' ? undefined : given);
  when(/^I load the bundle with --deployment "([^"]*)"$/, (given: string) => load(false, flag(given)));
  when(/^I apply the bundle with --deployment "([^"]*)"$/, (given: string) => load(true, flag(given)));
  when('I apply the bundle without --deployment', () => load(true, undefined));
  when(/^I load the bundle with --deployment "(.*)" and the bucket flags "(.*)"$/, (given: string, flags: string) =>
    load(false, flag(given), bucketFlags(flags)),
  );
  when(/^I apply the bundle without --deployment and the bucket flags "(.*)"$/, (flags: string) => load(true, undefined, bucketFlags(flags)));
  when('the target stops failing', () => {
    failOn = undefined;
    failPutOf = undefined;
  });

  given(/^the target uploads store fails when writing "(.*)"$/, (key: string) => {
    failPutOf = key;
  });

  given(/^another writer puts (the same|other) bytes at "([^"]*)" just before the load writes it$/, async (which: string, key: string) => {
    meanwhile = { key, bytes: which === 'the same' ? await readBundleFile(bundle, 'uploads', key) : new TextEncoder().encode('other writer') };
  });

  then('every file should have been written before the row transaction started', () => {
    const start = events.indexOf('transaction start');
    const puts = events.flatMap((event, index) => (event.startsWith('put ') ? [index] : []));
    expect(start).toBeGreaterThan(-1);
    expect(puts.length).toBeGreaterThan(0);
    expect(Math.max(...puts)).toBeLessThan(start);
  });

  then('no row transaction should have started', () => {
    expect(events).not.toContain('transaction start');
  });

  then(/^the failure should say "(.*)"$/, (text: string) => {
    expect((error as Error).message).toContain(text);
  });

  then(/^the failure should not mention "(.*)"$/, (text: string) => {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(text);
  });

  then('the load should succeed as a dry run', () => {
    expect(error).toBeUndefined();
    expect(report?.applied).toBe(false);
  });

  then('the load should succeed', () => {
    expect(error).toBeUndefined();
    expect(report).toBeDefined();
  });

  then(/^the report should say "(.*)"$/, (text: string) => {
    expect(formatLoadReport(report as LoadReport)).toContain(text);
  });

  then(/^the load should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(error).toBeInstanceOf(Error);
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then('the target should be untouched', async () => {
    for (const table of MOVED_TABLES) expect(await memory.count(table.name)).toBe(0);
    expect(await allKeys(target.uploads)).toEqual([]);
    expect(await allKeys(target.content)).toEqual([]);
  });

  then('the target stores should be empty', async () => {
    expect(await allKeys(target.uploads)).toEqual([]);
    expect(await allKeys(target.content)).toEqual([]);
  });

  then('the target content store should be empty', async () => {
    expect(await allKeys(target.content)).toEqual([]);
  });

  then('the target tables should be empty', async () => {
    for (const table of MOVED_TABLES) expect(await memory.count(table.name)).toBe(0);
  });

  then("every moved table on the target should hold the bundle's rows", async () => {
    // The one resolved URL of the fixtures moves to the target's API base (Git Issue #105, finding (a)); nothing else.
    const rebased = (rows: Row[]): Row[] =>
      apiBase === undefined
        ? rows
        : (JSON.parse(JSON.stringify(rows).replaceAll(`"${SOURCE_API_BASE}/api/words/w-fr/audio"`, `"${apiBase}/api/words/w-fr/audio"`)) as Row[]);
    for (const table of MOVED_TABLES) {
      const bundled = await readTableRows(bundle, table.name);
      expect(await memory.read(table.name)).toEqual(table.name === 'app_content_versions' ? rebased(bundled) : bundled);
    }
  });

  then('every bundle file should be in its target store with the same bytes', async () => {
    for (const file of manifest.files) {
      const store = file.store === 'uploads' ? target.uploads : target.content;
      const object = await store.get(file.key);
      expect(object?.bytes).toEqual(await readBundleFile(bundle, file.store, file.key));
      expect(object?.contentType).toBe(file.contentType);
    }
  });

  then("the target's public pack files should carry the immutable cache time", async () => {
    for (const key of await allKeys(target.content)) expect((await target.content.get(key))?.cacheControl).toBe(PACK_CACHE);
  });

  then("every moved table's counters should have been moved on", () => {
    expect(memory.counterResets).toEqual(MOVED_TABLES.map((table) => table.name));
  });

  then(/^the target's "(.*)" resolved document should hold "(.*)" at "(.*)"$/, async (id: string, value: string, pointer: string) => {
    const row = (await memory.read('app_content_versions')).find((entry) => entry['id'] === id);
    let node: unknown = row?.['resolved'];
    for (const segment of pointer.split('/').slice(1)) node = (node as Record<string, unknown> | undefined)?.[segment];
    expect(node).toBe(value);
  });

  then('the failure should list the files written', () => {
    const details = (error as Error & { details?: string }).details ?? '';
    expect(details).toContain('written: uploads words/w-fr/audio.mp3');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-load.service.feature'))], [steps]);
