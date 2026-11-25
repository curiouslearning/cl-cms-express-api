import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { buildZip } from '@test/support/zip-fixtures';
import { assertContentKey, iconPath, packManifestPath, type PackManifest } from '@/features/v2-format';
import { createMemoryObjectStore, type ObjectStore, type StoredObject } from '@/shared/storage/object-store';
import {
  backfillNeedsAttention,
  backfillPacks,
  formatBackfillReport,
  type BackfillPacksDeps,
  type BackfillReport,
} from '../content-items.backfill';
import { contentItemBlobs, fixtureZip } from '../content-items.blobs';
import { contentItemsFixtures } from '../content-items.fixtures';
import { DEFAULT_PACK_LIMITS } from '../content-items.pack-entries';
import { extractPack, PackConflictError } from '../content-items.packs';
import type { ContentItemRecord, ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';

const FIXTURE_PREFIX = 'c0000000-0000-4000-8000-0000000000';
const toId = (label: string): string => (/^\d\d$/.test(label) ? `${FIXTURE_PREFIX}${label}` : label);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const packPrefix = (id: string): string => `static/packs/${id}/`;

/** A content store that remembers its keys (the memory store cannot list) and records every write and delete. */
interface RecordingStore extends ObjectStore {
  keys: Set<string>;
  writes: string[];
  deletes: string[];
  failUnder?: string;
  failDeletesUnder?: string;
  wrongChecksumFor?: string;
}

const recordingStore = (inner: ObjectStore): RecordingStore => {
  const store: RecordingStore = {
    keys: new Set(),
    writes: [],
    deletes: [],
    putFile: inner.putFile,
    putBytes: async (key, bytes, contentType, options) => {
      store.writes.push(key);
      if (store.failUnder !== undefined && key.startsWith(store.failUnder)) throw new Error('store unavailable');
      const result = await inner.putBytes(key, bytes, contentType, options);
      store.keys.add(key);
      return key === store.wrongChecksumFor ? { ...result, checksum: 'sha256:0' } : result;
    },
    putStream: async (key, source, contentType, options) => {
      store.writes.push(key);
      if (store.failUnder !== undefined && key.startsWith(store.failUnder)) {
        source.destroy();
        throw new Error('store unavailable');
      }
      const result = await inner.putStream(key, source, contentType, options);
      store.keys.add(key);
      return result;
    },
    get: inner.get,
    exists: inner.exists,
    delete: async (key) => {
      store.deletes.push(key);
      if (store.failDeletesUnder !== undefined && key.startsWith(store.failDeletesUnder)) throw new Error('delete refused');
      await inner.delete(key);
      store.keys.delete(key);
    },
  };
  return store;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: ContentItemsRepository;
  let uploads: ObjectStore;
  let content: RecordingStore;
  let report: BackfillReport | undefined;
  let lines: string[] = [];
  let scratch = '';
  let extract: BackfillPacksDeps['extract'];
  let rememberedStore = new Map<string, StoredObject | undefined>();
  let rememberedRows: ContentItemRecord[] = [];
  let seededUploads: Record<string, StoredObject> = {};
  let rows: ContentItemRecord[] = [];
  let warnings: string[] = [];
  let deleteDuringRun: string | undefined;

  afterEach(() => {
    if (scratch !== '') rmSync(scratch, { recursive: true, force: true });
    scratch = '';
  });

  const item = async (label: string): Promise<ContentItemRecord> => {
    const row = (await repository.findAll()).find((candidate) => candidate.id === toId(label));
    if (!row) throw new Error(`No item ${label}`);
    return row;
  };
  const snapshot = async (): Promise<Map<string, StoredObject | undefined>> =>
    new Map(await Promise.all([...content.keys].sort().map(async (key) => [key, await content.get(key)] as const)));
  const run = async (dryRun: boolean): Promise<void> => {
    content.writes = [];
    content.deletes = [];
    warnings = [];
    const listed = repository;
    const repo: BackfillPacksDeps['repository'] = {
      findAll: async (filter) => {
        const all = await listed.findAll(filter);
        if (deleteDuringRun !== undefined) await listed.deleteByIds([deleteDuringRun]);
        return all;
      },
      update: (id, patch) => listed.update(id, patch),
    };
    report = await backfillPacks({
      repository: repo,
      logger: { warn: (msg) => warnings.push(msg), debug: () => undefined },
      uploads,
      content,
      limits: DEFAULT_PACK_LIMITS,
      dryRun,
      tempDir: scratch,
      ...(extract ? { extract } : {}),
    });
    lines = formatBackfillReport(report);
  };
  /** Spec 028's extraction of an item's stored ZIP, into a store of its own. */
  const reference = async (row: ContentItemRecord): Promise<{ store: ObjectStore; keys: string[]; manifest: PackManifest }> => {
    const store = createMemoryObjectStore({}, { assertKey: assertContentKey });
    const zipPath = path.join(scratch, `${row.id}.zip`);
    writeFileSync(zipPath, (await uploads.get(row.storageKey))?.bytes ?? new Uint8Array());
    const extracted = await extractPack({ zipPath, itemId: row.id, version: row.version, store, limits: DEFAULT_PACK_LIMITS });
    return { store, keys: extracted.keys, manifest: extracted.manifest };
  };
  /** Writes an item's pack into the content store as an upload would. */
  const extractInto = async (label: string): Promise<PackManifest> => {
    const row = await item(label);
    const zipPath = path.join(scratch, `${row.id}-given.zip`);
    writeFileSync(zipPath, (await uploads.get(row.storageKey))?.bytes ?? new Uint8Array());
    const extracted = await extractPack({ zipPath, itemId: row.id, version: row.version, store: content, limits: DEFAULT_PACK_LIMITS });
    return extracted.manifest;
  };
  /** `<03>` → its id, `<zip 07>` / `<icon 03>` → its stored keys. */
  const expand = async (text: string): Promise<string> => {
    let out = text;
    for (const [match, what, label] of text.matchAll(/<(?:(zip|icon) )?(\d\d)>/g)) {
      const row = rows.find((candidate) => candidate.id === toId(label ?? '')) ?? (await item(label ?? ''));
      out = out.replace(match, what === 'zip' ? row.storageKey : what === 'icon' ? (row.iconStorageKey ?? '') : row.id);
    }
    return out;
  };

  given('the fixture content items, none extracted, with their stored ZIPs and icons', async () => {
    scratch = mkdtempSync(path.join(tmpdir(), 'backfill-steps-'));
    repository = createMockContentItemsRepository();
    seededUploads = contentItemBlobs();
    uploads = createMemoryObjectStore(seededUploads);
    rows = await repository.findAll();
    extract = undefined;
    report = undefined;
    deleteDuringRun = undefined;
  });

  and(/^a content store holding only "(.*)"$/, async (key: string) => {
    content = recordingStore(createMemoryObjectStore({}, { assertKey: assertContentKey }));
    await content.putBytes(key, new Uint8Array(Buffer.from('ok')), 'text/plain');
  });

  given('the backfill ran', async () => {
    await run(false);
    expect(report?.items.every((entry) => entry.outcome === 'done')).toBe(true);
  });

  given('I remember the content store and the rows', async () => {
    rememberedStore = await snapshot();
    rememberedRows = await repository.findAll();
  });

  given(/^the item "(.*)" has a half-written pack: its files without its manifest, one of them with other bytes$/, async (label: string) => {
    const manifest = await extractInto(label);
    await content.delete(packManifestPath(toId(label)));
    const first = manifest.files[0]?.path ?? '';
    const key = `${packPrefix(toId(label))}files/${first}`;
    await content.delete(key);
    await content.putBytes(key, new Uint8Array(Buffer.from('stale bytes')), 'application/octet-stream');
  });

  given(/^the item "(.*)" has a complete pack in the content store$/, async (label: string) => {
    await extractInto(label);
  });

  and(/^the row of "(.*)" records its pack values$/, async (label: string) => {
    const manifest = JSON.parse(Buffer.from((await content.get(packManifestPath(toId(label))))?.bytes ?? []).toString('utf8')) as PackManifest;
    await repository.update(toId(label), { packBytes: manifest.totalBytes, packFileCount: manifest.files.length });
  });

  and(/^the row of "(.*)" has no icon values$/, async (label: string) => {
    await repository.update(toId(label), { iconBytes: null, iconSha256: null });
  });

  given(/^the stored ZIP of "(.*)" is gone$/, async (label: string) => {
    await uploads.delete((await item(label)).storageKey);
  });

  given(/^the stored icon of "(.*)" is gone$/, async (label: string) => {
    await uploads.delete((await item(label)).iconStorageKey ?? '');
  });

  given(/^the stored ZIP of "(.*)" holds "(.*)" and "(.*)"$/, async (label: string, first: string, second: string) => {
    const row = await item(label);
    await uploads.putBytes(row.storageKey, buildZip([{ name: first, data: 'one' }, { name: second, data: 'two' }]), 'application/zip');
  });

  given(/^the content store fails every write under the pack of "(.*)"$/, (label: string) => {
    content.failUnder = packPrefix(toId(label));
  });

  given(/^the item "(.*)" has a manifest "(.*)" in the content store$/, async (label: string, text: string) => {
    await content.putBytes(packManifestPath(toId(label)), new Uint8Array(Buffer.from(text)), 'application/json');
  });

  given('every extraction is refused because files already exist', () => {
    extract = () => Promise.reject(new PackConflictError());
  });

  given(
    /^a language item "(.*)" of "(.*)" "(.*)" version (\d+) without an icon, with its stored ZIP$/,
    async (id: string, engineSlug: string, langCode: string, version: string) => {
      const base = contentItemsFixtures()[2] as ContentItemRecord;
      const row: ContentItemRecord = { ...base, id, engineSlug, langCode, version: Number(version), storageKey: `zips/${id}.zip`, iconStorageKey: null };
      await repository.insert(row);
      await uploads.putBytes(row.storageKey, fixtureZip(row), 'application/zip');
      rows = await repository.findAll();
    },
  );

  given(/^the row of "(.*)" records pack bytes (\d+) and (\d+) files$/, async (label: string, bytes: string, files: string) => {
    await repository.update(toId(label), { packBytes: Number(bytes), packFileCount: Number(files) });
  });

  given(/^the item "(.*)" has the manifest of the item "(.*)" in the content store$/, async (label: string, other: string) => {
    const manifest = (await reference(await item(other))).manifest;
    await content.putBytes(packManifestPath(toId(label)), new Uint8Array(Buffer.from(JSON.stringify(manifest))), 'application/json');
  });

  given(/^the content store reports a wrong checksum for the icon of "(.*)"$/, (label: string) => {
    content.wrongChecksumFor = iconPath(toId(label));
  });

  given(/^the item "(.*)" is deleted while the backfill runs$/, (label: string) => {
    deleteDuringRun = toId(label);
  });

  given(/^the content store fails every delete under the pack of "(.*)"$/, (label: string) => {
    content.failDeletesUnder = packPrefix(toId(label));
  });

  when('the backfill runs', async () => {
    await run(false);
  });

  when('the backfill runs as a dry run', async () => {
    await run(true);
  });

  then(/^every item should be reported "(.*)"$/, (outcome: string) => {
    expect(report?.items.map((entry) => entry.outcome)).toEqual(rows.map(() => outcome));
  });

  then(/^the item "(.*)" should be reported "(.*)"$/, (label: string, outcome: string) => {
    expect(report?.items.find((entry) => entry.id === toId(label))?.outcome).toBe(outcome);
  });

  and("every item's pack should equal spec 028's extraction of its stored ZIP with its id and version", async () => {
    for (const row of rows) {
      const expected = await reference(row);
      for (const key of expected.keys) {
        expect({ key, object: await content.get(key) }).toEqual({ key, object: await expected.store.get(key) });
      }
      const stored = [...content.keys].filter((key) => key.startsWith(packPrefix(row.id)));
      expect(stored.sort()).toEqual([...expected.keys].sort());
    }
  });

  and("every item's row should record its pack's total bytes and file count", async () => {
    for (const row of await repository.findAll()) {
      const manifest = JSON.parse(Buffer.from((await content.get(packManifestPath(row.id)))?.bytes ?? []).toString('utf8')) as PackManifest;
      expect({ id: row.id, packBytes: row.packBytes, packFileCount: row.packFileCount }).toEqual({
        id: row.id,
        packBytes: manifest.totalBytes,
        packFileCount: manifest.files.length,
      });
    }
  });

  and('every language item should have its stored icon at its public icon path, with its size and SHA-256 on the row', async () => {
    for (const row of await repository.findAll()) {
      if (row.iconStorageKey === null) continue;
      const stored = seededUploads[row.iconStorageKey]?.bytes ?? new Uint8Array();
      const icon = await content.get(iconPath(row.id));
      expect(icon?.bytes).toEqual(stored);
      expect(icon?.contentType).toBe('image/png');
      expect({ bytes: row.iconBytes, sha: row.iconSha256 }).toEqual({ bytes: stored.byteLength, sha: sha256(stored) });
    }
  });

  and('the engine and core items should have no public icon and no icon values', async () => {
    for (const row of (await repository.findAll()).filter((candidate) => candidate.kind !== 'lang')) {
      expect(await content.exists(iconPath(row.id))).toBe(false);
      expect([row.iconBytes, row.iconSha256]).toEqual([null, null]);
    }
  });

  and('the uploads store and every other column of every row should be unchanged', async () => {
    for (const [key, object] of Object.entries(seededUploads)) expect(await uploads.get(key)).toEqual(object);
    const after = await repository.findAll();
    const strip = ({ packBytes: _a, packFileCount: _b, iconBytes: _c, iconSha256: _d, ...rest }: ContentItemRecord) => rest;
    expect(after.map(strip)).toEqual(rows.map(strip));
  });

  and(/^"(.*)" should still be in the content store$/, async (key: string) => {
    expect(await content.exists(key)).toBe(true);
  });

  then('the content store and the rows should be as remembered', async () => {
    expect(await snapshot()).toEqual(rememberedStore);
    expect(await repository.findAll()).toEqual(rememberedRows);
  });

  and('the content store should have had no write and no delete', () => {
    expect({ writes: content.writes, deletes: content.deletes }).toEqual({ writes: [], deletes: [] });
  });

  and(/^the report should mention "(.*)"$/, async (text: string) => {
    // Gherkin keeps `\"` as written: a quote inside the quoted step text.
    const wanted = await expand(text.replaceAll('\\"', '"'));
    expect(lines.some((line) => line.startsWith(wanted))).toBe(true);
  });

  and(/^the report should have the line "(.*)"$/, async (text: string) => {
    expect(lines).toContain(await expand(text));
  });

  and(/^the row of "(.*)" should still record pack bytes (\d+) and (\d+) files$/, async (label: string, bytes: string, files: string) => {
    const row = await item(label);
    expect([row.packBytes, row.packFileCount]).toEqual([Number(bytes), Number(files)]);
  });

  and(/^a warning "(.*)" should have been logged$/, (text: string) => {
    expect(warnings).toContain(text);
  });

  and(/^the report should start with "(.*)"$/, (text: string) => {
    expect(lines[0]).toBe(text);
  });

  and(/^the report should end with "(.*)"$/, (text: string) => {
    expect(lines.at(-1)).toBe(text);
  });

  and('the backfill should not need attention', () => {
    expect(backfillNeedsAttention(report as BackfillReport)).toBe(false);
  });

  and('the backfill should need attention', () => {
    expect(backfillNeedsAttention(report as BackfillReport)).toBe(true);
  });

  and(/^nothing should have been written or deleted under the pack of "(.*)"$/, (label: string) => {
    const prefix = packPrefix(toId(label));
    expect([...content.writes, ...content.deletes].filter((key) => key.startsWith(prefix))).toEqual([]);
  });

  and(/^nothing should be stored under the pack of "(.*)"$/, (label: string) => {
    expect([...content.keys].filter((key) => key.startsWith(packPrefix(toId(label))))).toEqual([]);
  });

  and(/^the row of "(.*)" should have no pack values$/, async (label: string) => {
    const row = await item(label);
    expect([row.packBytes, row.packFileCount, row.iconBytes, row.iconSha256]).toEqual([null, null, null, null]);
  });

  and(/^the manifest of "(.*)" should still be "(.*)"$/, async (label: string, text: string) => {
    expect(Buffer.from((await content.get(packManifestPath(toId(label))))?.bytes ?? []).toString('utf8')).toBe(text);
  });

  and(/^the item "(.*)" should have no public icon$/, async (id: string) => {
    expect(await content.exists(iconPath(toId(id)))).toBe(false);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.backfill.service.feature'))], [steps]);
