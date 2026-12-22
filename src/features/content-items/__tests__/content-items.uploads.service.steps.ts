import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { buildZip, createZipScratch, type ZipFixtureEntry } from '@test/support/zip-fixtures';
import { createMockEnginesRepository } from '@/features/engines';
import { assembleLanguageApps, createMockLanguageAppOverridesRepository, loadLanguageAppsInputs } from '@/features/language-apps';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey } from '@/features/v2-format';
import { AppError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import { createLocalObjectStore, createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import { solidPng } from '../content-items.blobs';
import type { UploadClaimsRepository } from '../content-items.claims.repository';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import type { ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
import { createSemaphore } from '../content-items.packs';
import { createUploadService, type UploadService } from '../content-items.uploads';
import type { UploadResult } from '../content-items.types';

const EDITOR = { id: 'c2000000-0000-4000-8000-000000000001', email: 'editor@curiouslearning.org', role: 'user', credential: 'session' } as const;
const LANG_FIELDS = { kind: 'lang', engineSlug: 'ftm', langCode: 'fr', versionNotes: '' } as const;
const PACK: ZipFixtureEntry[] = [
  { name: 'index.html', data: '<script src="/main.js"></script>' },
  { name: 'strings.json', data: '{"hello":"bonjour"}' },
];

interface LogLine {
  level: string;
  msg: string;
  fields: Record<string, unknown> | undefined;
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ReturnType<typeof createZipScratch>;
  let folders: string[];
  let contentInner: ObjectStore;
  let uploadsInner: ObjectStore;
  let repository: ContentItemsRepository;
  let events: string[];
  let contentWrites: string[];
  let privateWrites: string[];
  let lines: LogLine[];
  let packEntries: ZipFixtureEntry[];
  let holdsAllowed: number;
  let shutdown: AbortController;
  let failContent: (key: string) => boolean;
  let gate: { open: boolean; waiting: (() => void)[] };
  let results: (UploadResult | undefined)[];
  let failure: unknown;
  let tempZip: string | undefined;
  let zipBytes: Uint8Array;
  let iconBytes: Uint8Array;

  beforeEach(() => {
    scratch = createZipScratch();
    folders = [];
  });

  afterEach(() => {
    scratch.cleanup();
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  });

  given('an upload service with recording content and uploads stores', () => {
    contentInner = createMemoryObjectStore({}, { assertKey: assertContentKey });
    uploadsInner = createMemoryObjectStore();
    repository = createMockContentItemsRepository();
    events = [];
    contentWrites = [];
    privateWrites = [];
    lines = [];
    packEntries = PACK;
    holdsAllowed = Number.POSITIVE_INFINITY;
    shutdown = new AbortController();
    failContent = () => false;
    gate = { open: true, waiting: [] };
    results = [];
    failure = undefined;
    tempZip = undefined;
    iconBytes = solidPng('icon');
  });

  given('an upload service with local content and uploads stores in temporary folders', () => {
    const content = mkdtempSync(path.join(tmpdir(), 'cl-content-'));
    const uploads = mkdtempSync(path.join(tmpdir(), 'cl-objects-'));
    folders.push(content, uploads);
    contentInner = createLocalObjectStore(content, {}, { assertKey: assertContentKey });
    uploadsInner = createLocalObjectStore(uploads);
  });

  const waitForGate = (): Promise<void> =>
    gate.open ? Promise.resolve() : new Promise((resolve) => gate.waiting.push(resolve));

  /** The content store as the service sees it: records (and may hold or fail) every write. */
  const contentStore = (): ObjectStore => ({
    ...contentInner,
    putBytes: async (key, bytes, type, options) => {
      events.push(`content:${key}`);
      contentWrites.push(key);
      await waitForGate();
      if (failContent(key)) throw new Error('storage unavailable');
      return contentInner.putBytes(key, bytes, type, options);
    },
    putStream: async (key, source, type, options) => {
      events.push(`content:${key}`);
      contentWrites.push(key);
      await waitForGate();
      if (failContent(key)) {
        source.destroy();
        throw new Error('storage unavailable');
      }
      return contentInner.putStream(key, source, type, options);
    },
  });

  const uploadsStore = (): ObjectStore => ({
    ...uploadsInner,
    putFile: (key, file, type) => {
      events.push(`private:${key}`);
      privateWrites.push(key);
      return uploadsInner.putFile(key, file, type);
    },
  });

  const service = (): UploadService => {
    const engines = createMockEnginesRepository();
    const base = createMockUploadClaimsRepository();
    let holdsCalls = 0;
    const claims: UploadClaimsRepository = {
      ...base,
      holds: async (key, owner) => {
        holdsCalls += 1;
        return holdsCalls > holdsAllowed ? false : base.holds(key, owner);
      },
    };
    let ids = 0;
    const items = createContentItemsService({
      repository,
      engines,
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent: new Set<string>(), publishRunning: false }),
      pendingDeletions: createMockPendingPackDeletionsRepository(),
    });
    const record = (level: string) => (msg: string, fields?: Record<string, unknown>) => lines.push({ level, msg, fields });
    return createUploadService({
      repository: {
        ...repository,
        insert: (row) => {
          events.push('row');
          return repository.insert(row);
        },
      },
      objects: uploadsStore(),
      claims,
      engines,
      languageExists: () => Promise.resolve(true),
      contentObjects: contentStore(),
      logger: { info: record('info'), warn: record('warn'), debug: record('debug') },
      extractionTurns: createSemaphore(2),
      shutdownSignal: shutdown.signal,
      present: items.present,
      generateId: () => {
        ids += 1;
        return `item-${String(ids)}`;
      },
    });
  };

  const fileOf = (field: string, file: string, bytes: Uint8Array, name: string, mimeType: string): UploadedFile => ({
    field,
    path: file,
    size: bytes.byteLength,
    originalName: name,
    mimeType,
    head: bytes.slice(0, 8),
  });

  /** Writes fresh temporary files for one upload (the local uploads driver moves them). */
  const filesFor = (n: number) => {
    zipBytes = buildZip(packEntries);
    const zipFile = scratch.write(`pack-${String(n)}.zip`, zipBytes);
    const iconFile = scratch.write(`icon-${String(n)}.png`, iconBytes);
    tempZip = zipFile;
    return {
      file: fileOf('file', zipFile, zipBytes, 'pack.zip', 'application/zip'),
      icon: fileOf('icon', iconFile, iconBytes, 'icon.png', 'image/png'),
    };
  };

  const uploadOnce = async (withClaim: boolean): Promise<void> => {
    const uploads = service();
    const claim = withClaim ? await uploads.begin('key-1', EDITOR.email) : undefined;
    failure = undefined;
    try {
      results.push(await uploads.upload(LANG_FIELDS, filesFor(results.length + 1), EDITOR, claim));
    } catch (error: unknown) {
      failure = error;
    }
  };

  given('the claim will be taken over at the last fence check', () => {
    // Fence checks: before the version, before the extraction, before the settings and the row.
    holdsAllowed = 2;
  });

  /** Setups of the error outline (one step: an outline binds each step once, from its first example). */
  const setups: Record<string, () => Promise<unknown> | undefined> = {
    'the language pack has a file "../evil.js"': () => {
      packEntries = [...PACK, { name: '../evil.js', placeholder: '__/evil.js', data: 'x' }];
      return undefined;
    },
    'the content store already holds the pack\'s "index.html"': () =>
      contentInner.putBytes('static/packs/item-1/files/index.html', Buffer.from('theirs'), 'text/plain'),
    "the content store already holds the item's icon": () =>
      contentInner.putBytes('static/icons/item-1.png', Buffer.from('earlier icon'), 'image/png'),
    'the content store fails every write': () => {
      failContent = () => true;
      return undefined;
    },
    'the content store fails to store the icon': () => {
      failContent = (key) => key.startsWith('static/icons/');
      return undefined;
    },
    'the shutdown signal has fired': () => {
      shutdown.abort();
      return undefined;
    },
  };

  given(/^(the language pack has a file .*|the content store already holds .*|the content store fails .*|the shutdown signal has fired)$/, async (setup: string) => {
    const run = setups[setup];
    if (!run) throw new Error(`Unknown setup "${setup}"`);
    await run();
  });

  given('content store writes wait until released', () => {
    gate = { open: false, waiting: [] };
  });

  when(/^a language pack with an icon is uploaded(?: from a temporary file)?$/, async () => {
    await uploadOnce(false);
  });

  // Spec 029 Q6 (T010): the app list over the same mock repositories.
  given(/^the "(.*)" engine has a ready engine pack$/, async (engineSlug: string) => {
    const [seeded] = await repository.findAll({ kind: 'engine', engineSlug });
    if (!seeded) throw new Error(`No engine pack for "${engineSlug}"`);
    await repository.insert({ ...seeded, id: `${engineSlug}-engine-ready`, version: 99, packBytes: 100, packFileCount: 1 });
  });

  when('a language pack without an icon is uploaded', async () => {
    const uploads = service();
    failure = undefined;
    const { file } = filesFor(results.length + 1);
    try {
      results.push(await uploads.upload(LANG_FIELDS, { file }, EDITOR));
    } catch (error: unknown) {
      failure = error;
    }
  });

  then(/^the "(.*)" app list should show "(.*)" visible on the uploaded language pack$/, async (langCode: string, key: string) => {
    // The app the pack makes before anyone adds it to the language manifest (#124: the builder lists manifests only).
    const inputs = await loadLanguageAppsInputs(
      { contentItems: repository, engines: createMockEnginesRepository(), overrides: createMockLanguageAppOverridesRepository([]) },
      [langCode],
    );
    const list = assembleLanguageApps(inputs, langCode);
    const app = list.apps.find((candidate) => candidate.appKey === key);
    expect(app?.problems).toEqual([]);
    expect(app?.visible).toBe(true);
    expect(app?.packs.find((pack) => pack.kind === 'lang')?.id).toBe(results[0]?.item.id);
  });

  when('a language pack with an icon is uploaded with a claim', async () => {
    await uploadOnce(true);
  });

  let pending: Promise<unknown>[] = [];
  when('three uploads start at once', async () => {
    const uploads = service();
    pending = [1, 2, 3].map((n) => uploads.upload(LANG_FIELDS, filesFor(n), EDITOR));
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  when('the content store writes are released', () => {
    gate.open = true;
    for (const resolve of gate.waiting.splice(0)) resolve();
  });

  then('the upload should succeed', () => {
    expect(failure).toBeUndefined();
    expect(results).toHaveLength(1);
  });

  then(
    'the recorded steps should be the pack files, then the manifest, the content icon, the private ZIP, the private icon and the row',
    () => {
      const id = results[0]?.item.id ?? '';
      const files = events.slice(0, 2);
      expect([...files].sort()).toEqual([`content:static/packs/${id}/files/index.html`, `content:static/packs/${id}/files/strings.json`]);
      expect(events.slice(2)).toEqual([
        `content:static/packs/${id}/manifest.json`,
        `content:static/icons/${id}.png`,
        expect.stringMatching(/^private:zips\/.*\.zip$/),
        expect.stringMatching(/^private:icons\/.*\.png$/),
        'row',
      ]);
    },
  );

  then(/^the upload should be refused with (\d+)$/, (status: string) => {
    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).status).toBe(Number(status));
  });

  then(/^the upload should be refused with (\d+) saying "(.*)"$/, (status: string, message: string) => {
    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).status).toBe(Number(status));
    // `*` stands for any ZIP entry name (writes run in parallel, so which one fails first is not fixed).
    const pattern = new RegExp(`^${message.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === '*' ? '[^"]+' : `\\${c}`))}$`);
    expect((failure as AppError).message).toMatch(pattern);
  });

  then('every key written to either store should be gone', async () => {
    for (const key of contentWrites) {
      const object = await contentInner.get(key);
      // A key refused as "already exists" still holds the earlier object, never this upload's.
      if (object) expect(Buffer.from(object.bytes).toString()).toMatch(/^(theirs|earlier icon)$/);
    }
    for (const key of privateWrites) expect(await uploadsInner.exists(key)).toBe(false);
  });

  then('no row should have been recorded', async () => {
    expect(events).not.toContain('row');
    expect(await repository.findAll({ engineSlug: 'ftm', langCode: 'fr' })).toHaveLength(2);
  });

  then(
    'exactly one "pack extracted" info line should report the item id, the duration, the file count and the bytes',
    () => {
      const extracted = lines.filter((line) => line.msg === 'pack extracted');
      expect(extracted).toHaveLength(1);
      expect(extracted[0]?.level).toBe('info');
      expect(extracted[0]?.fields).toMatchObject({
        itemId: results[0]?.item.id,
        durationMs: expect.any(Number) as unknown,
        files: 2,
        bytes: '<script src="./main.js"></script>'.length + '{"hello":"bonjour"}'.length,
      });
    },
  );

  then("the item's icon in the content store should still be the earlier one", async () => {
    expect(Buffer.from((await contentInner.get('static/icons/item-1.png'))?.bytes ?? []).toString()).toBe('earlier icon');
  });

  then(/^only (\d+) uploads should have started writing to the content store$/, (count: string) => {
    const started = new Set(contentWrites.map((key) => /^static\/packs\/([^/]+)\//.exec(key)?.[1]));
    expect(started.size).toBe(Number(count));
  });

  then('all three uploads should succeed', async () => {
    const settled = await Promise.allSettled(pending);
    expect(settled.map((s) => s.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
  });

  then('the temporary file should be gone', () => {
    expect(tempZip && existsSync(tempZip)).toBe(false);
  });

  then('the private ZIP should be byte-equal to the uploaded ZIP', async () => {
    const id = results[0]?.item.id ?? '';
    const row = await repository.findById(id);
    const stored = await uploadsInner.get(row?.storageKey ?? '');
    expect(stored && createHash('sha256').update(stored.bytes).digest('hex')).toBe(
      createHash('sha256').update(zipBytes).digest('hex'),
    );
  });

  then('the pack should be in the content folder', () => {
    const id = results[0]?.item.id ?? '';
    const manifest = path.join(folders[0] ?? '', `static/packs/${id}/manifest.json`);
    expect(JSON.parse(readFileSync(manifest, 'utf8'))).toMatchObject({ itemId: id, files: [{ path: 'index.html' }, { path: 'strings.json' }] });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.uploads.service.feature'))], [steps]);
