import { createHash } from 'node:crypto';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { Transform, type Readable, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * What a put reports: the size and a checksum of the stored bytes, `<algorithm>:<hex>` (`sha256:` for the memory and
 * local drivers, `md5:` for GCS, taken from the upload response, never from reading the object back).
 */
export interface PutResult {
  size: number;
  checksum: string;
}

export const sha256Checksum = (bytes: Uint8Array): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
  /** The object's Cache-Control metadata, when the driver keeps it (memory, GCS; the local driver does not). */
  cacheControl?: string;
}

/** Options of `putBytes` and `putStream` (not `putFile`). Without them a put behaves as it always has. */
export interface PutOptions {
  /** Stored as object metadata (GCS `cacheControl`; the memory driver keeps it; the local driver ignores it). */
  cacheControl?: string;
  /** Create-only: refuse with `ObjectExistsError` when the key exists, leaving that object unchanged. */
  ifAbsent?: boolean;
}

/** Thrown by an `ifAbsent` put when the key already exists. The existing object is unchanged. */
export class ObjectExistsError extends Error {
  constructor(readonly key: string) {
    super(`An object already exists at "${key}"`);
    this.name = 'ObjectExistsError';
  }
}

/** Throws on a key the store must not accept. */
export type ObjectKeyRule = (key: string) => void;

export interface ObjectStoreOptions {
  /** The store's key rule (default `assertObjectKey`, the strict rule of the uploads store). */
  assertKey?: ObjectKeyRule;
}

/** Objects to create when a store opens without them (mock seed data). */
export type ObjectSeed = Record<string, StoredObject>;

/**
 * Port to blob storage (ZIPs, icons). Mock implementations: in-memory and a local directory.
 * Real buckets (GCS, R2; B-LATER-3) implement the same interface.
 */
export interface ObjectStore {
  /** Moves (or copies) a temporary file into the store, so uploads are never held in memory whole. */
  putFile: (key: string, filePath: string, contentType: string) => Promise<PutResult>;
  putBytes: (key: string, bytes: Uint8Array, contentType: string, options?: PutOptions) => Promise<PutResult>;
  /** Streams `source` into the object; the size is the bytes that went through. */
  putStream: (key: string, source: Readable, contentType: string, options?: PutOptions) => Promise<PutResult>;
  get: (key: string) => Promise<StoredObject | undefined>;
  /** Idempotent. */
  delete: (key: string) => Promise<void>;
  exists: (key: string) => Promise<boolean>;
  /** Every key that starts with `prefix` (plain string prefix), sorted (spec 035). */
  list: (prefix: string) => Promise<string[]>;
}

/** Plain string order, so every driver lists in the same order. */
export const byKey = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const KEY = /^[a-z0-9][a-z0-9/_.-]*$/;

/** Keys flow into file paths and bucket keys, so they are strict: lower-case, no `..` segments. */
export function assertObjectKey(key: string): void {
  if (!KEY.test(key) || key.split('/').some((segment) => segment === '..' || segment === '.' || segment === '')) {
    throw new Error(`Invalid object key "${key}"`);
  }
}

/** Counts and hashes (SHA-256) the bytes that pass through. */
export function createHashingCounter(): { stream: Transform; result: () => PutResult } {
  const hash = createHash('sha256');
  let size = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      hash.update(chunk);
      size += chunk.byteLength;
      done(null, chunk);
    },
  });
  return { stream, result: () => ({ size, checksum: `sha256:${hash.digest('hex')}` }) };
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

const readWhole = async (source: Readable): Promise<Uint8Array> => {
  const chunks: Buffer[] = [];
  for await (const chunk of source) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  return new Uint8Array(Buffer.concat(chunks));
};

const copyOf = (object: StoredObject): StoredObject => ({
  bytes: object.bytes.slice(),
  contentType: object.contentType,
  ...(object.cacheControl === undefined ? {} : { cacheControl: object.cacheControl }),
});

export function createMemoryObjectStore(seed: ObjectSeed = {}, { assertKey = assertObjectKey }: ObjectStoreOptions = {}): ObjectStore {
  const objects = new Map<string, StoredObject>(Object.entries(seed).map(([key, object]) => [key, copyOf(object)]));

  const putBytes = (key: string, bytes: Uint8Array, contentType: string, options: PutOptions = {}): Promise<PutResult> => {
    try {
      assertKey(key);
    } catch (error: unknown) {
      return Promise.reject(asError(error));
    }
    if (options.ifAbsent && objects.has(key)) return Promise.reject(new ObjectExistsError(key));
    objects.set(key, copyOf({ bytes, contentType, ...(options.cacheControl === undefined ? {} : { cacheControl: options.cacheControl }) }));
    return Promise.resolve({ size: bytes.byteLength, checksum: sha256Checksum(bytes) });
  };

  return {
    // The in-memory store is memory by definition; it reads the file only once the upload is complete.
    putFile: (key, filePath, contentType) => putBytes(key, new Uint8Array(readFileSync(filePath)), contentType),
    putBytes,
    putStream: async (key, source, contentType, options = {}) => {
      try {
        assertKey(key);
        if (options.ifAbsent && objects.has(key)) throw new ObjectExistsError(key);
      } catch (error: unknown) {
        source.destroy();
        throw error;
      }
      // Nothing is stored until the whole stream is in: a stream that fails halfway leaves no object.
      return putBytes(key, await readWhole(source), contentType, options);
    },
    get: (key) => {
      const object = objects.get(key);
      return Promise.resolve(object && copyOf(object));
    },
    delete: (key) => {
      objects.delete(key);
      return Promise.resolve();
    },
    exists: (key) => Promise.resolve(objects.has(key)),
    list: (prefix) => Promise.resolve([...objects.keys()].filter((key) => key.startsWith(prefix)).sort(byKey)),
  };
}

const isExists = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'EEXIST';

/** Files under `dir`, each with a `<file>.type` sidecar holding its content type. Seeds are written once. */
export function createLocalObjectStore(
  dir: string,
  seed: ObjectSeed = {},
  { assertKey = assertObjectKey }: ObjectStoreOptions = {},
): ObjectStore {
  const root = path.resolve(dir);
  const fileFor = (key: string): string => {
    assertKey(key);
    const file = path.resolve(root, key);
    if (!file.startsWith(root + path.sep)) throw new Error(`Invalid object key "${key}"`);
    return file;
  };
  /**
   * Removes `folder` and its parents while they are empty, never the store root itself. The store's methods are
   * synchronous, so in one process no write can land between the check and the removal.
   */
  const pruneEmptyFolders = (folder: string): void => {
    for (let current = folder; current.startsWith(root + path.sep); current = path.dirname(current)) {
      try {
        if (readdirSync(current).length > 0) return;
        rmdirSync(current);
      } catch {
        // Gone already, or a file arrived meanwhile: either way there is nothing (more) to prune.
        return;
      }
    }
  };
  const writeType = (file: string, contentType: string): void => {
    writeFileSync(`${file}.type`, contentType, 'utf8');
  };
  /**
   * The `.type` sidecar of a new file. Create-only puts create it with `wx` too: when it already exists (an object
   * named `<key>.type`), the new file is removed again and the put refused, so neither object changes.
   */
  const finishType = (key: string, file: string, contentType: string, ifAbsent: boolean): void => {
    if (!ifAbsent) {
      writeType(file, contentType);
      return;
    }
    try {
      writeFileSync(`${file}.type`, contentType, { encoding: 'utf8', flag: 'wx' });
    } catch (error: unknown) {
      rmSync(file, { force: true });
      throw isExists(error) ? new ObjectExistsError(key) : error;
    }
  };

  mkdirSync(root, { recursive: true });
  for (const [key, object] of Object.entries(seed)) {
    const file = fileFor(key);
    if (existsSync(file)) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, object.bytes);
    writeType(file, object.contentType);
  }

  return {
    putFile: (key, filePath, contentType) => {
      const file = fileFor(key);
      mkdirSync(path.dirname(file), { recursive: true });
      try {
        renameSync(filePath, file);
      } catch {
        // Across devices a rename fails; copy instead (the caller deletes its temporary file).
        copyFileSync(filePath, file);
      }
      writeType(file, contentType);
      return Promise.resolve({ size: statSync(file).size, checksum: sha256Checksum(readFileSync(file)) });
    },
    putBytes: (key, bytes, contentType, options = {}) => {
      try {
        const file = fileFor(key);
        const ifAbsent = options.ifAbsent === true;
        mkdirSync(path.dirname(file), { recursive: true });
        try {
          writeFileSync(file, bytes, { flag: ifAbsent ? 'wx' : 'w' });
        } catch (error: unknown) {
          throw isExists(error) ? new ObjectExistsError(key) : error;
        }
        finishType(key, file, contentType, ifAbsent);
        return Promise.resolve({ size: bytes.byteLength, checksum: sha256Checksum(bytes) });
      } catch (error: unknown) {
        return Promise.reject(asError(error));
      }
    },
    putStream: async (key, source, contentType, options = {}) => {
      let file: string;
      try {
        file = fileFor(key);
        mkdirSync(path.dirname(file), { recursive: true });
      } catch (error: unknown) {
        source.destroy();
        throw error;
      }
      const ifAbsent = options.ifAbsent === true;
      const target = createWriteStream(file, { flags: ifAbsent ? 'wx' : 'w' });
      const opened = { created: false };
      target.once('open', () => {
        opened.created = true;
      });
      const counter = createHashingCounter();
      try {
        await pipeline(source, counter.stream, target);
      } catch (error: unknown) {
        // Remove the partial file this put created; never a file that was there before (a refused create).
        if (opened.created) rmSync(file, { force: true });
        throw isExists(error) ? new ObjectExistsError(key) : error;
      }
      finishType(key, file, contentType, ifAbsent);
      return counter.result();
    },
    get: (key) => {
      const file = fileFor(key);
      if (!existsSync(file)) return Promise.resolve(undefined);
      const contentType = existsSync(`${file}.type`) ? readFileSync(`${file}.type`, 'utf8') : 'application/octet-stream';
      return Promise.resolve({ bytes: new Uint8Array(readFileSync(file)), contentType });
    },
    delete: (key) => {
      const file = fileFor(key);
      rmSync(file, { force: true });
      rmSync(`${file}.type`, { force: true });
      pruneEmptyFolders(path.dirname(file));
      return Promise.resolve();
    },
    exists: (key) => Promise.resolve(existsSync(fileFor(key))),
    list: (prefix) => {
      // Walk the deepest folder the prefix names, then keep the keys that start with it.
      const folder = path.resolve(root, prefix.slice(0, prefix.lastIndexOf('/') + 1));
      if (folder !== root && !folder.startsWith(root + path.sep)) return Promise.resolve([]);
      const keys: string[] = [];
      const walk = (dir: string): void => {
        if (!existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          // A `<file>.type` next to its file is the file's content type, not an object.
          else if (!(entry.name.endsWith('.type') && existsSync(full.slice(0, -'.type'.length)))) {
            keys.push(path.relative(root, full).split(path.sep).join('/'));
          }
        }
      };
      walk(folder);
      return Promise.resolve(keys.filter((key) => key.startsWith(prefix)).sort(byKey));
    },
  };
}
