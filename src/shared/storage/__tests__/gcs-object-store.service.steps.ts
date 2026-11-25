import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { fakeGcsBucket as fakeBucket, type FakeGcsObject as FakeObject } from '@test/support/fake-gcs-bucket';
import { featurePath } from '@test/support/test-app';
import { loadObjectStoreConfig, objectStoreConfigOf } from '@/config/env';
import { createGcsObjectStore, type GcsWriteOptions } from '../gcs-object-store';
import { ObjectExistsError, type ObjectStore, type StoredObject } from '../object-store';
import { contentTargetOf, createConfiguredObjectStore, describeObjectStore } from '../object-store-config';

const parseEnv = (list: string): NodeJS.ProcessEnv =>
  Object.fromEntries(
    list.split(', ').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, value];
    }),
  );

const steps: StepDefinitions = ({ given, when, then }) => {
  let objects: Map<string, FakeObject>;
  let failures: { readCode?: number };
  let store: ObjectStore;
  let put: { size: number; checksum: string } | undefined;
  let reads: { downloads: number };
  let scratch: string | undefined;
  let writes: GcsWriteOptions[];
  let refused: unknown;
  let prefixes: string[] = [];

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  const tempDir = (): string => {
    scratch ??= mkdtempSync(path.join(tmpdir(), 'cl-gcs-test-'));
    return scratch;
  };

  given('a GCS object store over a fake bucket', () => {
    objects = new Map();
    failures = {};
    reads = { downloads: 0 };
    writes = [];
    prefixes = [];
    store = createGcsObjectStore(fakeBucket(objects, failures, reads, writes, prefixes));
    put = undefined;
    refused = undefined;
  });

  given(/^a GCS object store over a fake bucket that accepts keys starting with "(.*)"$/, (prefix: string) => {
    store = createGcsObjectStore(fakeBucket(objects, failures, reads, writes), {
      assertKey: (key) => {
        if (!key.startsWith(prefix)) throw new Error(`Invalid object key "${key}"`);
      },
    });
  });

  when(/^I put the bytes "(.*)" as "(.*)" with the type "(.*)" only if absent$/, async (text: string, key: string, type: string) => {
    try {
      put = await store.putBytes(key, new TextEncoder().encode(text), type, { ifAbsent: true });
    } catch (error: unknown) {
      refused = error;
    }
  });

  when(
    /^I put the bytes "(.*)" as "(.*)" with the type "(.*)" and Cache-Control "(.*)"$/,
    async (text: string, key: string, type: string, cacheControl: string) => {
      put = await store.putBytes(key, new TextEncoder().encode(text), type, { cacheControl });
    },
  );

  when(/^I put a stream of "(.*)" as "(.*)" with the type "(.*)"$/, async (text: string, key: string, type: string) => {
    put = await store.putStream(key, Readable.from([Buffer.from(text)]), type);
  });

  then(/^the last write stream options should be exactly content type "(.*)" and not resumable$/, (type: string) => {
    expect(writes.at(-1)).toEqual({ contentType: type, resumable: false });
  });

  then(/^the last write stream should carry the precondition ifGenerationMatch (\d+)$/, (generation: string) => {
    expect(writes.at(-1)?.preconditionOpts).toEqual({ ifGenerationMatch: Number(generation) });
  });

  then(/^the last write stream should carry the metadata Cache-Control "(.*)"$/, (cacheControl: string) => {
    expect(writes.at(-1)?.metadata).toEqual({ cacheControl });
  });

  then('the put should be refused because the object exists', () => {
    expect(refused).toBeInstanceOf(ObjectExistsError);
  });

  then(/^reading "(.*)" should report Cache-Control "(.*)"$/, async (key: string, cacheControl: string) => {
    expect((await store.get(key))?.cacheControl).toBe(cacheControl);
  });

  given(/^the bucket holds "(.*)" with no content type$/, (key: string) => {
    objects.set(key, { bytes: Buffer.from('raw'), contentType: undefined, via: 'stream' });
  });

  given(/^the bucket fails reads with code (\d+)$/, (code: string) => {
    failures.readCode = Number(code);
  });

  when(/^I put the bytes "(.*)" as "(.*)" with the type "([^"]*)"$/, async (text: string, key: string, type: string) => {
    put = await store.putBytes(key, new TextEncoder().encode(text), type);
  });

  when(/^I put a temporary file holding "(.*)" as "(.*)" with the type "(.*)"$/, async (text: string, key: string, type: string) => {
    const file = path.join(tempDir(), 'upload');
    writeFileSync(file, text);
    put = await store.putFile(key, file, type);
  });

  then(/^listing "(.*)" should give "(.*)"$/, async (prefix: string, keys: string) => {
    expect(await store.list(prefix)).toEqual(keys.split(', '));
  });

  then(/^the bucket should have been asked for the prefix "(.*)"$/, (prefix: string) => {
    expect(prefixes).toEqual([prefix]);
  });

  when(/^I delete "(.*)"$/, async (key: string) => {
    await store.delete(key);
  });

  then(/^the put should report (\d+) bytes$/, (size: string) => {
    expect(put?.size).toBe(Number(size));
  });

  then(/^the put should report the checksum "(.*)"$/, (checksum: string) => {
    expect(put?.checksum).toBe(checksum);
  });

  then('no object should have been downloaded', () => {
    expect(reads.downloads).toBe(0);
  });

  then(/^reading "(.*)" should give "(.*)" typed "(.*)"$/, async (key: string, text: string, type: string) => {
    const object = (await store.get(key)) as StoredObject;
    expect({ text: Buffer.from(object.bytes).toString(), type: object.contentType }).toEqual({ text, type });
  });

  then(/^reading "(.*)" should give nothing$/, async (key: string) => {
    expect(await store.get(key)).toBeUndefined();
  });

  then(/^reading "(.*)" should fail$/, async (key: string) => {
    await expect(store.get(key)).rejects.toThrow('denied');
  });

  then(/^the bucket should hold "(.*)" uploaded as one non-resumable stream$/, (key: string) => {
    expect(objects.get(key)?.via).toBe('stream');
  });

  then(/^"(.*)" should (not )?exist$/, async (key: string, not: string | undefined) => {
    expect(await store.exists(key)).toBe(!not);
  });

  then(/^putting the key "(.*)" should be refused$/, async (key: string) => {
    const before = objects.size;
    await expect(store.putBytes(key, new Uint8Array(1), 'audio/mpeg')).rejects.toThrow('Invalid object key');
    expect(objects.has(key)).toBe(false);
    expect(objects.size).toBe(before);
  });

  then(/^the configuration "(.*)" should open the bucket "(.*)"$/, async (list: string, bucket: string) => {
    const config = loadObjectStoreConfig(parseEnv(list));
    expect(config).toEqual({ driver: 'gcs', bucket });
    expect(describeObjectStore(config)).toBe(`the GCS bucket ${bucket}`);
    const opened: string[] = [];
    await createConfiguredObjectStore(config, {
      openBucket: (name) => {
        opened.push(name);
        return Promise.resolve(fakeBucket(new Map(), {}));
      },
    });
    expect(opened).toEqual([bucket]);
  });

  then(/^the content target of the GCS bucket "(.*)" should be "(.*)"$/, (bucket: string, target: string) => {
    expect(contentTargetOf({ driver: 'gcs', bucket })).toBe(target);
  });

  then(/^the content target of the local directory "(.*)" should be "(.*)"$/, (dir: string, target: string) => {
    expect(contentTargetOf({ driver: 'local', dir })).toBe(target);
  });

  then(/^the configuration "(.*)" should use the local directory "(.*)"$/, (list: string, dir: string) => {
    const config = loadObjectStoreConfig(parseEnv(list));
    expect(config).toEqual({ driver: 'local', dir });
    expect(describeObjectStore(config)).toBe(`the local directory ${dir}`);
  });

  then(/^the configuration "(.*)" should be refused naming "(.*)"$/, (list: string, name: string) => {
    expect(() => loadObjectStoreConfig(parseEnv(list))).toThrow(name);
    expect(() =>
      objectStoreConfigOf({ OBJECT_STORE_DIR: 'x', OBJECT_STORE_DRIVER: 'gcs', GCS_CMS_BUCKET: undefined }),
    ).toThrow(name);
  });

  const seed = { 'seed/one.txt': { bytes: new TextEncoder().encode('seeded'), contentType: 'text/plain' } };

  then('a local store opened with a seed should hold it', async () => {
    const local = await createConfiguredObjectStore({ driver: 'local', dir: tempDir() }, { seed });
    expect(await local.exists('seed/one.txt')).toBe(true);
  });

  then('a GCS store opened with a seed should not write it', async () => {
    const bucketObjects = new Map<string, FakeObject>();
    await createConfiguredObjectStore(
      { driver: 'gcs', bucket: 'cms-files' },
      { seed, openBucket: () => Promise.resolve(fakeBucket(bucketObjects, {})) },
    );
    expect(bucketObjects.size).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'gcs-object-store.service.feature'))], [steps]);
