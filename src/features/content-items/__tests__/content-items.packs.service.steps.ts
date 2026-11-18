import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { buildZip, createZipScratch, patchBytes, type ZipFixtureEntry } from '@test/support/zip-fixtures';
import { assertContentKey, createV2Validator, type PackManifest } from '@/features/v2-format';
import {
  createLocalObjectStore,
  createMemoryObjectStore,
  type ObjectStore,
  type PutOptions,
  type PutResult,
} from '@/shared/storage/object-store';
import { openZip, type ZipReader } from '@/shared/zip/zip-reader';
import { DEFAULT_PACK_LIMITS, PACK_CACHE_CONTROL, type PackLimits } from '../content-items.pack-entries';
import { extractPack, storePackIcon, type ExtractedPack } from '../content-items.packs';

const SEEDED: Record<string, string> = { 'static/ping.txt': 'ok', 'static/packs/other/files/a.png': 'other' };
const IMMUTABLE = 'public, max-age=31536000, immutable';
const md5 = (bytes: Uint8Array): string => createHash('md5').update(bytes).digest('hex');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const text = (bytes: Uint8Array | undefined): string => Buffer.from(bytes ?? new Uint8Array()).toString('utf8');

const TWO_TIER: ZipFixtureEntry[] = [
  { name: 'index.html', data: '<html><script src="/feedTheMonster.js"></script></html>' },
  { name: 'feedTheMonster.js', data: 'var __webpack_require__={};__webpack_require__.p="/";' },
  { name: 'assets/x.png', data: 'PNGDATA' },
  { name: 'lang/', data: '' },
];
const nFiles = (count: number): ZipFixtureEntry[] =>
  Array.from({ length: count }, (_, i) => ({ name: `f${String(i).padStart(2, '0')}.bin`, data: `file ${String(i)}` }));

const REFUSED: Record<string, ZipFixtureEntry[] | string> = {
  'zip-slip': [{ name: 'ok.txt', data: 'ok' }, { name: '../evil.js', placeholder: '__/evil.js', data: 'x' }],
  backslash: [{ name: 'ok.txt', data: 'ok' }, { name: 'a\\b.png', placeholder: 'a_b.png', data: 'x' }],
  symlink: [{ name: 'ok.txt', data: 'ok' }, { name: 'link', data: 'ok.txt', symlink: true }],
  duplicate: [{ name: 'a.png', data: 'one' }, { name: 'a.png', placeholder: 'z.png', data: 'two' }],
  'case clash': [{ name: 'Img/A.png', data: 'one' }, { name: 'img/a.png', data: 'two' }],
  'three files': [{ name: 'a', data: 'aa' }, { name: 'b', data: 'bb' }, { name: 'c', data: 'cc' }],
  'only clutter': [{ name: 'img/', data: '' }, { name: '__MACOSX/x', data: 'x' }, { name: '.DS_Store', data: 'x' }],
  'not a zip': 'this is not a ZIP archive at all',
};

interface Spy {
  started: string[];
  starts: { key: string; via: 'bytes' | 'stream' }[];
  landedAfterFailure: string[];
  inFlight: number;
  peak: number;
  bytesInFlight: number;
  bytesPeak: number;
  deletes: { key: string; start: number; end: number }[];
  deletesInFlight: number;
  deletesPeak: number;
}

const newSpy = (): Spy => ({
  started: [],
  starts: [],
  landedAfterFailure: [],
  inFlight: 0,
  peak: 0,
  bytesInFlight: 0,
  bytesPeak: 0,
  deletes: [],
  deletesInFlight: 0,
  deletesPeak: 0,
});

interface Behaviour {
  failWriteAt?: number;
  /** Fails the first `putStream`; `failedAt` records how many writes had started by then. */
  failFirstStream?: boolean;
  failedAt?: number;
  /** Called once the first streamed write has failed. */
  onFail?: () => void;
  failManifest?: boolean;
  failDeletes?: Set<string>;
  wrongChecksum?: boolean;
  /** Holds each write until 40 have started or no write started for 30 ms. */
  holdWrites?: boolean;
  slowDeletes?: boolean;
  onWriteStart?: (count: number) => void;
}

/** The test's view of a store: a real (memory or local) store, wrapped to record, hold or fail calls. */
function spyStore(inner: ObjectStore, spy: Spy, behaviour: Behaviour, failed: { at?: number }): ObjectStore {
  let clock = 0;
  let held: (() => void)[] = [];
  let idle: NodeJS.Timeout | undefined;
  const releaseAll = (): void => {
    const waiting = held;
    held = [];
    for (const resolve of waiting) resolve();
  };
  const hold = (): Promise<void> => {
    if (!behaviour.holdWrites) return Promise.resolve();
    return new Promise((resolve) => {
      held.push(resolve);
      if (idle) clearTimeout(idle);
      if (held.length >= 40) releaseAll();
      else idle = setTimeout(releaseAll, 30);
    });
  };
  const write = async (key: string, via: 'bytes' | 'stream', run: () => Promise<PutResult>, source?: Readable): Promise<PutResult> => {
    spy.started.push(key);
    spy.starts.push({ key, via });
    behaviour.onWriteStart?.(spy.started.length);
    spy.inFlight += 1;
    spy.peak = Math.max(spy.peak, spy.inFlight);
    if (via === 'bytes') {
      spy.bytesInFlight += 1;
      spy.bytesPeak = Math.max(spy.bytesPeak, spy.bytesInFlight);
    }
    try {
      await hold();
      const isManifest = key.endsWith('/manifest.json');
      if (behaviour.failFirstStream && via === 'stream' && behaviour.failedAt === undefined) {
        behaviour.failedAt = spy.started.length;
        behaviour.onFail?.();
        source?.destroy();
        throw new Error('storage unavailable');
      }
      if ((behaviour.failWriteAt === spy.started.length && !isManifest) || (behaviour.failManifest && isManifest)) {
        source?.destroy();
        throw new Error('storage unavailable');
      }
      const result = await run();
      if (failed.at !== undefined) spy.landedAfterFailure.push(key);
      return behaviour.wrongChecksum ? { ...result, checksum: `sha256:${'0'.repeat(64)}` } : result;
    } finally {
      spy.inFlight -= 1;
      if (via === 'bytes') spy.bytesInFlight -= 1;
    }
  };
  return {
    ...inner,
    putBytes: (key, bytes, type, options?: PutOptions) => write(key, 'bytes', () => inner.putBytes(key, bytes, type, options)),
    putStream: (key, source, type, options?: PutOptions) =>
      write(key, 'stream', () => inner.putStream(key, source, type, options), source),
    delete: async (key) => {
      clock += 1;
      const record = { key, start: clock, end: 0 };
      spy.deletes.push(record);
      spy.deletesInFlight += 1;
      spy.deletesPeak = Math.max(spy.deletesPeak, spy.deletesInFlight);
      try {
        if (behaviour.slowDeletes) await new Promise((resolve) => setTimeout(resolve, 2));
        if (behaviour.failDeletes?.has(key)) throw new Error('delete refused');
        await inner.delete(key);
      } finally {
        spy.deletesInFlight -= 1;
        clock += 1;
        record.end = clock;
      }
    },
  };
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ReturnType<typeof createZipScratch>;
  let localDir: string | undefined;
  let inner: ObjectStore;
  let spy: Spy;
  let behaviour: Behaviour;
  let failed: { at?: number };
  let zipFile: string;
  let fixture: ZipFixtureEntry[];
  let result: ExtractedPack | undefined;
  let iconResult: { key: string; size: number; sha256: string } | undefined;
  let iconBytes: Uint8Array;
  let iconFile: string;
  let failure: unknown;
  let clock: (() => number) | undefined;
  let watchedClosed: boolean;
  let warnings: { msg: string; fields: Record<string, unknown> | undefined }[];
  let debugs: { msg: string; fields: Record<string, unknown> | undefined }[];
  let closeCount: number;

  const seedStore = (store: ObjectStore): Promise<unknown> =>
    Promise.all(Object.entries(SEEDED).map(([key, value]) => store.putBytes(key, Buffer.from(value), 'text/plain')));

  beforeEach(() => {
    scratch = createZipScratch();
    localDir = undefined;
    spy = newSpy();
    behaviour = {};
    failed = {};
    fixture = [];
    result = undefined;
    iconResult = undefined;
    failure = undefined;
    clock = undefined;
    watchedClosed = false;
    warnings = [];
    debugs = [];
    closeCount = 0;
  });

  afterEach(() => {
    scratch.cleanup();
    if (localDir) rmSync(localDir, { recursive: true, force: true });
  });

  const store = (): ObjectStore => spyStore(inner, spy, behaviour, failed);
  const writeZip = (entries: ZipFixtureEntry[], level: 0 | 6 = 6): void => {
    fixture = entries;
    zipFile = scratch.write('upload.zip', buildZip(entries, { level }));
  };
  const keptFixture = (): ZipFixtureEntry[] =>
    fixture.filter((e) => !e.name.endsWith('/') && (typeof e.data === 'string' ? e.data.length > 0 : true));

  given(/^a content store holding "(.*)" and another pack's file "(.*)"$/, async () => {
    inner = createMemoryObjectStore({}, { assertKey: assertContentKey });
    await seedStore(inner);
  });

  given('a local content store in a temporary folder', async () => {
    localDir = mkdtempSync(path.join(tmpdir(), 'cl-content-'));
    inner = createLocalObjectStore(localDir, {}, { assertKey: assertContentKey });
    await seedStore(inner);
  });

  given('the two-tier engine ZIP', () => {
    writeZip(TWO_TIER);
  });

  given(/^a ZIP with "(.*)" holding "(.*)" and "(.*)" holding "(.*)"$/, (a: string, aData: string, b: string, bData: string) => {
    writeZip([
      { name: a, data: aData.replaceAll('\\"', '"') },
      { name: b, data: bData },
    ]);
  });

  given(/^a ZIP of (\d+) files$/, (count: string) => {
    writeZip(nFiles(Number(count)));
  });

  given(/^a ZIP of (\d+) big root JS bundles and (\d+) images$/, (bundles: string, images: string) => {
    const big = `var __webpack_require__={};__webpack_require__.p="/";${'x'.repeat(1024 * 1024)}`;
    writeZip([
      ...Array.from({ length: Number(bundles) }, (_, i) => ({ name: `bundle${String(i)}.js`, data: big })),
      ...Array.from({ length: Number(images) }, (_, i) => ({ name: `img/i${String(i)}.png`, data: `png ${String(i)}` })),
    ]);
  });

  given(
    'a ZIP with "a.txt" holding "a", "img/", "__MACOSX/._a.txt", "x/.DS_Store", "Thumbs.db" and an empty "empty.txt"',
    () => {
      writeZip([
        { name: 'a.txt', data: 'a' },
        { name: 'img/', data: '' },
        { name: '__MACOSX/._a.txt', data: 'mac' },
        { name: 'x/.DS_Store', data: 'ds' },
        { name: 'Thumbs.db', data: 'thumbs' },
        { name: 'empty.txt', data: '' },
      ]);
    },
  );

  given(/^the refused ZIP "(.*)"$/, (name: string) => {
    const refused = REFUSED[name];
    if (refused === undefined) throw new Error(`Unknown refused ZIP "${name}"`);
    if (typeof refused === 'string') zipFile = scratch.write('upload.zip', Buffer.from(refused));
    else writeZip(refused);
  });

  given(
    /^a stored ZIP with "(.*)" holding "(.*)", "(.*)" holding "(.*)" damaged to "(.*)"$/,
    (a: string, aData: string, b: string, bData: string, damaged: string) => {
      zipFile = scratch.write(
        'upload.zip',
        patchBytes(
          buildZip(
            [
              { name: a, data: aData },
              { name: b, data: bData },
            ],
            { level: 0 },
          ),
          bData,
          damaged,
        ),
      );
    },
  );

  given(/^the store already holds "(.*)" with "(.*)"$/, async (key: string, value: string) => {
    await inner.putBytes(key, Buffer.from(value), 'text/plain');
    SEEDED_EXTRA.set(key, value);
  });
  const SEEDED_EXTRA = new Map<string, string>();
  beforeEach(() => {
    SEEDED_EXTRA.clear();
  });

  given('the store records its writes', () => {
    // Every store in this feature records its writes.
  });

  given(/^the store holds every write until 40 have started or the peak stops growing$/, () => {
    behaviour.holdWrites = true;
  });

  given(/^the store fails its (\d+)(?:st|nd|rd|th) write$/, (n: string) => {
    behaviour.failWriteAt = Number(n);
  });

  given('the store fails its next write', () => {
    behaviour.failWriteAt = spy.started.length + 1;
  });

  given('the store fails the manifest write and records its deletes', () => {
    behaviour.failManifest = true;
    behaviour.slowDeletes = true;
  });

  given(/^the store fails its (\d+)(?:st|nd|rd|th) write and fails to delete "(.*)"$/, (n: string, key: string) => {
    behaviour.failWriteAt = Number(n);
    behaviour.failDeletes = new Set([key]);
  });

  let heldNames: string[] = [];
  given(
    /^a ZIP with "(.*)", "(.*)" and "(.*)" where opening "(.*)" and "(.*)" waits for the failed write$/,
    (a: string, b: string, c: string, heldB: string, heldC: string) => {
      writeZip([
        { name: a, data: 'png a' },
        { name: b, data: 'png b' },
        { name: c, data: 'var __webpack_require__={};__webpack_require__.p="/";' },
      ]);
      heldNames = [heldB, heldC];
    },
  );

  when(/^it is extracted as item "(.*)" version (\d+) through the holding ZIP reader$/, async (id: string, version: string) => {
    let release: () => void = () => undefined;
    const failedWrite = new Promise<void>((resolve) => {
      release = resolve;
    });
    behaviour.onFail = () => {
      // Let the held entries finish opening only after the failure (a macrotask later, as a slow read would).
      setTimeout(release, 5);
    };
    await extract(id, Number(version), {
      openZip: async (file) => {
        const reader = await openZip(file);
        return {
          ...reader,
          openEntry: async (entry) => {
            if (heldNames.includes(entry.name)) await failedWrite;
            return reader.openEntry(entry);
          },
        };
      },
    });
  });

  then(/^only "(.*)" should have been written to$/, (key: string) => {
    expect(spy.started).toEqual([key]);
  });

  given('the store fails its first streamed write', () => {
    behaviour.failFirstStream = true;
  });

  then('no write should have started after the failed one', async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(behaviour.failedAt).toBeDefined();
    expect(spy.started).toHaveLength(behaviour.failedAt ?? -1);
  });

  given('the store reports a wrong checksum', () => {
    behaviour.wrongChecksum = true;
  });

  given(/^the "(.*)" extraction case$/, async (which: string) => {
    if (which === 'refused entry') {
      const refused = REFUSED['zip-slip'];
      if (Array.isArray(refused)) writeZip(refused);
      return;
    }
    writeZip(TWO_TIER);
    if (which === 'write failure') behaviour.failWriteAt = 1;
    if (which === 'conflict') await inner.putBytes('static/packs/pack-1/files/assets/x.png', Buffer.from('theirs'), 'image/png');
  });

  given(/^a clock that moves (\d+) ms during the extraction$/, (ms: string) => {
    const times = [1000, 1000 + Number(ms)];
    clock = () => times.shift() ?? 0;
  });

  given('an icon PNG', () => {
    iconBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    iconFile = scratch.write('icon.png', iconBytes);
  });

  const logger = {
    warn: (msg: string, fields?: Record<string, unknown>) => warnings.push({ msg, fields }),
    debug: (msg: string, fields?: Record<string, unknown>) => debugs.push({ msg, fields }),
  };

  const extract = async (
    itemId: string,
    version: number,
    extra: { concurrency?: number; limits?: PackLimits; signal?: AbortSignal; openZip?: (p: string) => Promise<ZipReader> } = {},
  ): Promise<void> => {
    failure = undefined;
    try {
      result = await extractPack(
        {
          zipPath: zipFile,
          itemId,
          version,
          store: store(),
          limits: extra.limits ?? DEFAULT_PACK_LIMITS,
          ...(extra.signal ? { signal: extra.signal } : {}),
          ...(extra.concurrency ? { concurrency: extra.concurrency } : {}),
        },
        { logger, ...(clock ? { now: clock } : {}), ...(extra.openZip ? { openZip: extra.openZip } : {}) },
      );
    } catch (error: unknown) {
      failure = error;
      failed.at = spy.started.length;
    }
  };

  when(/^it is extracted as item "(.*)" version (\d+)$/, async (id: string, version: string) => {
    await extract(id, Number(version));
  });

  when(/^it is extracted as item "(.*)" version (\d+) with (default|\d+) write slots$/, async (id: string, version: string, slots: string) => {
    await extract(id, Number(version), slots === 'default' ? {} : { concurrency: Number(slots) });
  });

  when(/^it is extracted as item "(.*)" version (\d+) with the limits (.*)$/, async (id: string, version: string, limits: string) => {
    const parsed = /^(\d+) files, (\d+) bytes$/.exec(limits);
    await extract(id, Number(version), parsed ? { limits: { maxFiles: Number(parsed[1]), maxBytes: Number(parsed[2]) } } : {});
  });

  when(
    /^it is extracted as item "(.*)" version (\d+) with (\d+) write slots and the stop signal fires once (\d+) writes have started$/,
    async (id: string, version: string, slots: string, after: string) => {
      const controller = new AbortController();
      behaviour.onWriteStart = (count) => {
        if (count === Number(after)) controller.abort();
      };
      await extract(id, Number(version), { concurrency: Number(slots), signal: controller.signal });
    },
  );

  when(/^it is extracted as item "(.*)" version (\d+) through a watched ZIP reader$/, async (id: string, version: string) => {
    await extract(id, Number(version), {
      openZip: async (file) => {
        const reader = await openZip(file);
        return {
          ...reader,
          close: () => {
            closeCount += 1;
            watchedClosed = true;
            reader.close();
          },
        };
      },
    });
  });

  when(/^the icon is stored for item "(.*)"$/, async (id: string) => {
    failure = await captureError(async () => {
      iconResult = await storePackIcon({ iconPath: iconFile, itemId: id, store: store() });
    });
  });

  const manifestOf = async (key: string): Promise<unknown> => JSON.parse(text((await inner.get(key))?.bytes)) as unknown;

  then(/^every kept file should be stored under "(.*)"$/, async (prefix: string) => {
    for (const entry of keptFixture()) expect(await inner.exists(`${prefix}${entry.name}`)).toBe(true);
  });

  then(/^every kept file should be on disk under "(.*)"$/, (prefix: string) => {
    for (const entry of keptFixture()) expect(existsSync(path.join(localDir ?? '', prefix, entry.name))).toBe(true);
    expect(readFileSync(path.join(localDir ?? '', prefix, 'feedTheMonster.js'), 'utf8')).toContain('.p="./"');
  });

  then(
    /^"index.html" and "feedTheMonster.js" should be stored rewritten and "assets\/x.png" unchanged$/,
    async () => {
      const base = 'static/packs/pack-1/files/';
      expect(text((await inner.get(`${base}index.html`))?.bytes)).toBe('<html><script src="./feedTheMonster.js"></script></html>');
      expect(text((await inner.get(`${base}feedTheMonster.js`))?.bytes)).toBe('var __webpack_require__={};__webpack_require__.p="./";');
      expect(text((await inner.get(`${base}assets/x.png`))?.bytes)).toBe('PNGDATA');
    },
  );

  then(/^the manifest "(.*)" should pass the spec 026 validator$/, async (key: string) => {
    expect(createV2Validator().packManifest(await manifestOf(key))).toMatchObject({ valid: true });
  });

  then(
    /^the manifest should have indexRel "(.*)", patchVersion "(.*)", version (\d+) and files sorted by path$/,
    (indexRel: string, patchVersion: string, version: string) => {
      const manifest = result?.manifest as PackManifest;
      expect(manifest).toMatchObject({ indexRel, patchVersion, version: Number(version) });
      const paths = manifest.files.map((f) => f.path);
      expect(paths).toEqual([...paths].sort());
    },
  );

  then(/^the manifest should have indexRel "(.*)"$/, (indexRel: string) => {
    expect(failure).toBeUndefined();
    expect(result?.manifest.indexRel).toBe(indexRel);
  });

  then('each manifest file should match the stored bytes, and totalBytes their sum', async () => {
    const manifest = result?.manifest as PackManifest;
    let total = 0;
    for (const file of manifest.files) {
      const bytes = (await inner.get(`static/packs/${manifest.itemId}/files/${file.path}`))?.bytes ?? new Uint8Array();
      expect(file).toEqual({ path: file.path, size: bytes.byteLength, md5: md5(bytes), sha256: sha256(bytes) });
      total += bytes.byteLength;
    }
    expect(manifest.totalBytes).toBe(total);
    expect(await manifestOf(`static/packs/${manifest.itemId}/manifest.json`)).toEqual(manifest);
  });

  then('the result keys should be the files and then the manifest', () => {
    const manifest = result?.manifest as PackManifest;
    const keys = result?.keys ?? [];
    expect(keys.at(-1)).toBe(`static/packs/${manifest.itemId}/manifest.json`);
    expect([...keys.slice(0, -1)].sort()).toEqual(manifest.files.map((f) => `static/packs/${manifest.itemId}/files/${f.path}`).sort());
  });

  then(/^the folder entry "(.*)" should not be stored$/, (name: string) => {
    expect(result?.manifest.files.map((f) => f.path)).not.toContain(name);
    expect(spy.started.some((key) => key.includes(`/files/${name}`))).toBe(false);
  });

  then(/^the stored "(.*)" should be "(.*)"$/, async (file: string, content: string) => {
    expect(text((await inner.get(`static/packs/${result?.manifest.itemId ?? ''}/files/${file}`))?.bytes)).toBe(content);
  });

  then(/^"(.*)" should be typed "(.*)" with the immutable Cache-Control$/, async (key: string, type: string) => {
    expect(await inner.get(key)).toMatchObject({ contentType: type, cacheControl: IMMUTABLE });
  });

  then(/^the last recorded write should be "(.*)"$/, (key: string) => {
    expect(spy.started.at(-1)).toBe(key);
    expect(spy.started.filter((k) => k === key)).toHaveLength(1);
  });

  then(/^at most (\d+) writes should have been in flight at once$/, (peak: string) => {
    expect(failure).toBeUndefined();
    expect(spy.peak).toBe(Number(peak));
  });

  then(/^at most (\d+) byte writes should have been in flight at once$/, (peak: string) => {
    expect(failure).toBeUndefined();
    expect(spy.bytesPeak).toBeLessThanOrEqual(Number(peak));
    expect(spy.bytesPeak).toBeGreaterThan(0);
  });

  then(/^the (\d+) images should have been streamed, never written as bytes$/, (count: string) => {
    const images = spy.starts.filter((s) => s.key.includes('/files/img/'));
    expect(images).toHaveLength(Number(count));
    expect(images.every((s) => s.via === 'stream')).toBe(true);
  });

  then(/^the manifest should list only "(.*)"$/, (list: string) => {
    expect(failure).toBeUndefined();
    expect(result?.manifest.files.map((f) => f.path)).toEqual(list.split(', '));
  });

  then(/^the skipped empty files should be "(.*)"$/, (list: string) => {
    expect(result?.skippedEmpty).toEqual(list.split(', '));
  });

  then(/^a debug line should name "(.*)"$/, (name: string) => {
    expect(debugs.some((line) => line.fields?.['name'] === name)).toBe(true);
  });

  then(/^"(.*)" should be stored$/, async (key: string) => {
    expect(await inner.exists(key)).toBe(true);
  });

  then(/^it should fail with a PackEntryError saying "(.*)"$/, (message: string) => {
    expectErrorNamed(failure, 'PackEntryError');
    expect((failure as Error).message).toBe(message);
  });

  then(/^it should fail with a (PackConflictError|PackStoreError|PackAbortedError)$/, (name: string) => {
    expectErrorNamed(failure, name);
  });

  then('it should fail with a PackStoreError naming a ZIP entry', () => {
    expectErrorNamed(failure, 'PackStoreError');
    expect((failure as Error).message).toMatch(/^Could not store "f\d\d\.bin" from the ZIP\. Nothing was kept; try again\.$/);
  });

  then('no write should have been attempted', () => {
    expect(spy.started).toEqual([]);
  });

  const expectOnlySeeded = async (): Promise<void> => {
    for (const [key, value] of [...Object.entries(SEEDED), ...SEEDED_EXTRA]) {
      expect(text((await inner.get(key))?.bytes)).toBe(value);
    }
    for (const key of spy.started) {
      if (!SEEDED_EXTRA.has(key)) expect(await inner.exists(key)).toBe(false);
    }
  };

  then('the store should hold only what it held before', expectOnlySeeded);

  then(/^"(.*)" should still hold "(.*)"$/, async (key: string, value: string) => {
    expect(text((await inner.get(key))?.bytes)).toBe(value);
  });

  then(/^no other key under "(.*)" should remain$/, async (prefix: string) => {
    for (const key of spy.started) {
      if (key.startsWith(prefix) && !SEEDED_EXTRA.has(key)) expect(await inner.exists(key)).toBe(false);
    }
    expect(spy.deletes.map((d) => d.key)).not.toContain([...SEEDED_EXTRA.keys()][0]);
  });

  then('no write should land after the extraction failed', async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(spy.landedAfterFailure).toEqual([]);
    await expectOnlySeeded();
  });

  then('the failed key should have been deleted', () => {
    const failedKey = spy.started[(behaviour.failWriteAt ?? 0) - 1];
    expect(spy.deletes.map((d) => d.key)).toContain(failedKey);
  });

  then(
    /^the first delete should be "(.*)", finished before any other delete started$/,
    (key: string) => {
      const [first, ...rest] = spy.deletes;
      expect(first?.key).toBe(key);
      expect(rest.length).toBeGreaterThan(0);
      for (const other of rest) expect(other.start).toBeGreaterThan(first?.end ?? Infinity);
    },
  );

  then(/^at most (\d+) deletes should have been in flight at once$/, (peak: string) => {
    expect(spy.deletesPeak).toBe(Number(peak));
  });

  then(/^a warning should name the key "(.*)"$/, (key: string) => {
    expect(warnings.some((line) => line.fields?.['key'] === key)).toBe(true);
  });

  then(/^exactly (\d+) writes should have started$/, (count: string) => {
    expect(spy.started).toHaveLength(Number(count));
  });

  then('the ZIP reader should have been closed', () => {
    expect(watchedClosed).toBe(true);
    expect(closeCount).toBe(1);
  });

  then(/^the duration should be (\d+) ms$/, (ms: string) => {
    expect(result?.durationMs).toBe(Number(ms));
  });

  then(/^"(.*)" should hold the icon's bytes typed "(.*)" with the immutable Cache-Control$/, async (key: string, type: string) => {
    const object = await inner.get(key);
    expect(object && Buffer.from(object.bytes).equals(Buffer.from(iconBytes))).toBe(true);
    expect(object).toMatchObject({ contentType: type, cacheControl: PACK_CACHE_CONTROL });
  });

  then("the icon result should report its size and SHA-256", () => {
    expect(iconResult).toEqual({ key: 'static/icons/lang-1.png', size: iconBytes.byteLength, sha256: sha256(iconBytes) });
    expect(iconResult?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  then(/^the folder "(.*)" should not exist$/, (folder: string) => {
    expect(existsSync(path.join(localDir ?? '', folder))).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.packs.service.feature'))], [steps]);
