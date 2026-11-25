import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  createLocalObjectStore,
  createMemoryObjectStore,
  ObjectExistsError,
  type ObjectSeed,
  type ObjectStore,
  type ObjectStoreOptions,
  type PutOptions,
} from '../object-store';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (data: Uint8Array): string => new TextDecoder().decode(data);

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: string;
  let store: ObjectStore;
  let seed: ObjectSeed;
  let tempFile: string;
  let storedSize: number | undefined;
  let storedChecksum: string | undefined;
  let refused: unknown;
  let putError: unknown;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-store-'));
    seed = {};
    refused = undefined;
    putError = undefined;
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const open = (kind: string, options: ObjectStoreOptions = {}): ObjectStore =>
    kind === 'local'
      ? createLocalObjectStore(path.join(scratch, 'objects'), seed, options)
      : createMemoryObjectStore(seed, options);

  /** Puts by bytes or by stream; remembers the result or the error. */
  const attempt = async (how: string, key: string, content: string, type: string, options: PutOptions): Promise<void> => {
    putError = undefined;
    try {
      const put =
        how === 'stream'
          ? await store.putStream(key, Readable.from([Buffer.from(content)]), type, options)
          : await store.putBytes(key, bytes(content), type, options);
      storedSize = put.size;
      storedChecksum = put.checksum;
    } catch (error: unknown) {
      putError = error;
    }
  };

  given(/^a (in-memory|local) object store whose keys must start with "(.*)"$/, (kind: string, prefix: string) => {
    store = open(kind, {
      assertKey: (key) => {
        if (!key.startsWith(prefix)) throw new Error(`Invalid object key "${key}"`);
      },
    });
  });

  when(/^I (put bytes|stream) "(.*)" into "(.*)" with type "(.*)" only if absent$/, async (how: string, content: string, key: string, type: string) => {
    await attempt(how, key, content, type, { ifAbsent: true });
  });

  when(/^I stream "(.*)" into "(.*)" with type "(.*)" and Cache-Control "(.*)"$/, async (content: string, key: string, type: string, cacheControl: string) => {
    await attempt('stream', key, content, type, { cacheControl });
  });

  when(/^I stream "(.*)" into "(.*)" with type "([^"]*)"$/, async (content: string, key: string, type: string) => {
    await attempt('stream', key, content, type, {});
  });

  when(/^I stream "(.*)" that then fails into "(.*)" with type "(.*)"$/, async (content: string, key: string, type: string) => {
    putError = undefined;
    const failing = new Readable({ read() {} });
    failing.push(Buffer.from(content));
    setImmediate(() => failing.destroy(new Error('broken upload')));
    try {
      await store.putStream(key, failing, type);
    } catch (error: unknown) {
      putError = error;
    }
  });

  then('the put should succeed', () => {
    expect(putError).toBeUndefined();
  });

  then('the put should fail', () => {
    expect(putError).toBeInstanceOf(Error);
  });

  then('the put should be refused because the object exists', () => {
    expect(putError).toBeInstanceOf(ObjectExistsError);
  });

  then(/^reading "(.*)" should report Cache-Control "(.*)"$/, async (key: string, cacheControl: string) => {
    expect((await store.get(key))?.cacheControl).toBe(cacheControl);
  });

  then(/^reading "(.*)" should report no Cache-Control$/, async (key: string) => {
    const object = await store.get(key);
    expect(object).toBeDefined();
    expect(object?.cacheControl).toBeUndefined();
  });

  then(/^the store should hold no file for "(.*)" and no type sidecar$/, (key: string) => {
    expect(existsSync(path.join(scratch, 'objects', key))).toBe(false);
    expect(existsSync(path.join(scratch, 'objects', `${key}.type`))).toBe(false);
  });

  given(/^a (in-memory|local) object store$/, (kind: string) => {
    store = open(kind);
  });

  given(/^a local object store seeded with "(.*)" containing "(.*)"$/, (key: string, content: string) => {
    seed = { [key]: { bytes: bytes(content), contentType: 'text/plain' } };
    store = open('local');
  });

  given(/^a temporary file containing "(.*)"$/, (content: string) => {
    tempFile = path.join(scratch, 'upload.tmp');
    writeFileSync(tempFile, content);
  });

  when(/^I store the bytes "(.*)" as "(.*)" with type "(.*)"$/, async (content: string, key: string, type: string) => {
    try {
      const put = await store.putBytes(key, bytes(content), type);
      storedSize = put.size;
      storedChecksum = put.checksum;
    } catch (error: unknown) {
      refused = error;
    }
  });

  when(/^I store the temporary file as "(.*)" with type "(.*)"$/, async (key: string, type: string) => {
    const put = await store.putFile(key, tempFile, type);
    storedSize = put.size;
    storedChecksum = put.checksum;
  });

  then(/^listing "(.*)" should give (nothing|"(.*)")$/, async (prefix: string, nothing: string, keys: string | undefined) => {
    expect(await store.list(prefix)).toEqual(nothing === 'nothing' ? [] : (keys ?? '').split(', '));
  });

  when(/^I delete "(.*)" twice$/, async (key: string) => {
    await store.delete(key);
    await store.delete(key);
  });

  when('the local object store is opened again with the same seed', () => {
    store = open('local');
  });

  then(/^reading "(.*)" should give the bytes "(.*)" with type "(.*)"$/, async (key: string, content: string, type: string) => {
    const object = await store.get(key);
    expect(object && { text: text(object.bytes), contentType: object.contentType }).toEqual({ text: content, contentType: type });
  });

  then(/^reading "(.*)" should give nothing$/, async (key: string) => {
    expect(await store.get(key)).toBeUndefined();
  });

  then(/^"(.*)" should exist$/, async (key: string) => {
    expect(await store.exists(key)).toBe(true);
  });

  then(/^"(.*)" should not exist$/, async (key: string) => {
    expect(await store.exists(key)).toBe(false);
  });

  then(/^the stored size should be (\d+)$/, (size: string) => {
    expect(storedSize).toBe(Number(size));
  });

  then(/^the stored checksum should be "(.*)"$/, (checksum: string) => {
    expect(storedChecksum).toBe(checksum);
  });

  then('the store should refuse the key', () => {
    expect(refused).toBeInstanceOf(Error);
  });

  then(/^the store folder "(.*)" should be gone$/, (folder: string) => {
    expect(existsSync(path.join(scratch, 'objects', folder))).toBe(false);
  });

  then(/^the store folder "(.*)" should remain$/, (folder: string) => {
    expect(existsSync(path.join(scratch, 'objects', folder))).toBe(true);
  });

  then('the store root should remain', () => {
    expect(existsSync(path.join(scratch, 'objects'))).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'object-store.service.feature'))], [steps]);
