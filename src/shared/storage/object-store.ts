import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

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
  putBytes: (key: string, bytes: Uint8Array, contentType: string) => Promise<PutResult>;
  get: (key: string) => Promise<StoredObject | undefined>;
  /** Idempotent. */
  delete: (key: string) => Promise<void>;
  exists: (key: string) => Promise<boolean>;
}

const KEY = /^[a-z0-9][a-z0-9/_.-]*$/;

/** Keys flow into file paths and bucket keys, so they are strict: lower-case, no `..` segments. */
export function assertObjectKey(key: string): void {
  if (!KEY.test(key) || key.split('/').some((segment) => segment === '..' || segment === '.' || segment === '')) {
    throw new Error(`Invalid object key "${key}"`);
  }
}

export function createMemoryObjectStore(seed: ObjectSeed = {}): ObjectStore {
  const objects = new Map<string, StoredObject>(
    Object.entries(seed).map(([key, object]) => [key, { bytes: object.bytes.slice(), contentType: object.contentType }]),
  );

  const putBytes = (key: string, bytes: Uint8Array, contentType: string): Promise<PutResult> => {
    assertObjectKey(key);
    objects.set(key, { bytes: bytes.slice(), contentType });
    return Promise.resolve({ size: bytes.byteLength, checksum: sha256Checksum(bytes) });
  };

  return {
    // The in-memory store is memory by definition; it reads the file only once the upload is complete.
    putFile: (key, filePath, contentType) => putBytes(key, new Uint8Array(readFileSync(filePath)), contentType),
    putBytes,
    get: (key) => {
      const object = objects.get(key);
      return Promise.resolve(object && { bytes: object.bytes.slice(), contentType: object.contentType });
    },
    delete: (key) => {
      objects.delete(key);
      return Promise.resolve();
    },
    exists: (key) => Promise.resolve(objects.has(key)),
  };
}

/** Files under `dir`, each with a `<file>.type` sidecar holding its content type. Seeds are written once. */
export function createLocalObjectStore(dir: string, seed: ObjectSeed = {}): ObjectStore {
  const root = path.resolve(dir);
  const fileFor = (key: string): string => {
    assertObjectKey(key);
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
    putBytes: (key, bytes, contentType) => {
      const file = fileFor(key);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, bytes);
      writeType(file, contentType);
      return Promise.resolve({ size: bytes.byteLength, checksum: sha256Checksum(bytes) });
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
  };
}
