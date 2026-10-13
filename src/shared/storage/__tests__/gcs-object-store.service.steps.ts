import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { loadObjectStoreConfig, objectStoreConfigOf } from '@/config/env';
import { createGcsObjectStore, type GcsBucket, type GcsFile } from '../gcs-object-store';
import type { ObjectStore, StoredObject } from '../object-store';
import { createConfiguredObjectStore, describeObjectStore } from '../object-store-config';

interface FakeObject {
  bytes: Buffer;
  contentType: string | undefined;
  /** How it was written: one `save` request or a write stream. */
  via: 'save' | 'stream';
}

/** An in-memory stand-in for a bucket: the subset of the client the driver uses, with GCS's 404 errors. */
function fakeBucket(objects: Map<string, FakeObject>, failures: { readCode?: number }): GcsBucket {
  const notFound = (): Error => Object.assign(new Error('No such object'), { code: 404 });
  return {
    file: (name): GcsFile => ({
      save: (data, { contentType }) => {
        objects.set(name, { bytes: Buffer.from(data), contentType, via: 'save' });
        return Promise.resolve();
      },
      createWriteStream: ({ contentType }) => {
        const chunks: Buffer[] = [];
        return new Writable({
          write(chunk: Buffer, _encoding, done) {
            chunks.push(chunk);
            done();
          },
          final(done) {
            objects.set(name, { bytes: Buffer.concat(chunks), contentType, via: 'stream' });
            done();
          },
        });
      },
      download: () => {
        const object = objects.get(name);
        return object ? Promise.resolve([object.bytes]) : Promise.reject(notFound());
      },
      getMetadata: () => {
        if (failures.readCode !== undefined) return Promise.reject(Object.assign(new Error('denied'), { code: failures.readCode }));
        const object = objects.get(name);
        return object ? Promise.resolve([{ contentType: object.contentType }]) : Promise.reject(notFound());
      },
      exists: () => Promise.resolve([objects.has(name)]),
      delete: ({ ignoreNotFound }) => {
        if (!objects.delete(name) && !ignoreNotFound) return Promise.reject(notFound());
        return Promise.resolve();
      },
    }),
  };
}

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
  let put: { size: number } | undefined;
  let scratch: string | undefined;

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
    store = createGcsObjectStore(fakeBucket(objects, failures));
    put = undefined;
  });

  given(/^the bucket holds "(.*)" with no content type$/, (key: string) => {
    objects.set(key, { bytes: Buffer.from('raw'), contentType: undefined, via: 'save' });
  });

  given(/^the bucket fails reads with code (\d+)$/, (code: string) => {
    failures.readCode = Number(code);
  });

  when(/^I put the bytes "(.*)" as "(.*)" with the type "(.*)"$/, async (text: string, key: string, type: string) => {
    put = await store.putBytes(key, new TextEncoder().encode(text), type);
  });

  when(/^I put a temporary file holding "(.*)" as "(.*)" with the type "(.*)"$/, async (text: string, key: string, type: string) => {
    const file = path.join(tempDir(), 'upload');
    writeFileSync(file, text);
    put = await store.putFile(key, file, type);
  });

  when(/^I delete "(.*)"$/, async (key: string) => {
    await store.delete(key);
  });

  then(/^the put should report (\d+) bytes$/, (size: string) => {
    expect(put).toEqual({ size: Number(size) });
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

  then(/^the bucket should hold "(.*)" saved in one request$/, (key: string) => {
    expect(objects.get(key)?.via).toBe('save');
  });

  then(/^"(.*)" should (not )?exist$/, async (key: string, not: string | undefined) => {
    expect(await store.exists(key)).toBe(!not);
  });

  then(/^putting the key "(.*)" should be refused$/, async (key: string) => {
    await expect(store.putBytes(key, new Uint8Array(1), 'audio/mpeg')).rejects.toThrow('Invalid object key');
    expect(objects.size).toBe(0);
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
