import { createReadStream, statSync } from 'node:fs';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertObjectKey, byKey, ObjectExistsError, type ObjectStore, type ObjectStoreOptions, type PutOptions, type PutResult } from './object-store';

/** The write stream options the driver sends; `metadata` and `preconditionOpts` only when a put asks for them. */
export interface GcsWriteOptions {
  contentType: string;
  resumable: boolean;
  metadata?: { cacheControl: string };
  /** `ifGenerationMatch: 0`: the upload succeeds only if no object exists yet (else 412). */
  preconditionOpts?: { ifGenerationMatch: number };
}

/** The parts of a `@google-cloud/storage` File the driver uses (a fake implements it in tests). */
export interface GcsFile {
  /**
   * The stream finishes once the upload response is in. It does not emit that response to the caller (in
   * `@google-cloud/storage` 8.3.0 only `uri`, `progress` and `response` are forwarded; `metadata` is consumed
   * internally): the client stores it on the File as `metadata` instead.
   */
  createWriteStream: (options: GcsWriteOptions) => NodeJS.WritableStream;
  /** The object's resource as the client last received it: after an upload, the response, with `md5Hash` in base64. */
  readonly metadata: { md5Hash?: string | undefined };
  download: () => Promise<[Buffer]>;
  getMetadata: () => Promise<[{ contentType?: string | undefined; cacheControl?: string | undefined }, ...unknown[]]>;
  exists: () => Promise<[boolean]>;
  delete: (options: { ignoreNotFound: boolean }) => Promise<unknown>;
}

/** The parts of a `@google-cloud/storage` Bucket the driver uses. */
export interface GcsBucket {
  file: (name: string) => GcsFile;
  /** The objects whose names start with `prefix`, every page (`autoPaginate`). */
  getFiles: (query: { prefix: string; autoPaginate: boolean }) => Promise<[{ name: string }[], ...unknown[]]>;
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;

/** True for the API's "no such object" answer. */
const isNotFound = (error: unknown): boolean => codeOf(error) === 404;

/** The write options for a put: exactly `{ contentType, resumable: false }` when the put has no options. */
const writeOptions = (contentType: string, options: PutOptions): GcsWriteOptions => ({
  contentType,
  resumable: false,
  ...(options.cacheControl === undefined ? {} : { metadata: { cacheControl: options.cacheControl } }),
  ...(options.ifAbsent ? { preconditionOpts: { ifGenerationMatch: 0 } } : {}),
});

/** Counts the bytes that pass through. */
const byteCounter = (): { stream: Transform; size: () => number } => {
  let size = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      size += chunk.byteLength;
      done(null, chunk);
    },
  });
  return { stream, size: () => size };
};

/**
 * ObjectStore over a Google Cloud Storage bucket (`OBJECT_STORE_DRIVER=gcs`). Keys are object names; the content
 * type is the object's metadata. Uploads are single requests (not resumable): files are small (5 MB phonics, the
 * content ZIP limit is the largest).
 */
export function createGcsObjectStore(bucket: GcsBucket, { assertKey = assertObjectKey }: ObjectStoreOptions = {}): ObjectStore {
  const file = (key: string): GcsFile => {
    assertKey(key);
    return bucket.file(key);
  };

  /**
   * One non-resumable upload; the checksum is the MD5 in the upload response, which the client sets as the File's
   * metadata before the stream finishes, so nothing is read back (CLT-189: the stream itself never emits it).
   */
  const upload = async (
    key: string,
    source: Readable,
    contentType: string,
    options: PutOptions = {},
    knownSize?: number,
  ): Promise<PutResult> => {
    let target: GcsFile;
    try {
      target = file(key);
    } catch (error: unknown) {
      source.destroy();
      throw error;
    }
    const counter = byteCounter();
    try {
      await pipeline(source, counter.stream, target.createWriteStream(writeOptions(contentType, options)));
    } catch (error: unknown) {
      // 412 Precondition Failed: an object already exists at the key (ifGenerationMatch: 0).
      if (options.ifAbsent && codeOf(error) === 412) throw new ObjectExistsError(key);
      throw error;
    }
    const size = knownSize ?? counter.size();
    const md5Hash: unknown = target.metadata.md5Hash;
    if (typeof md5Hash !== 'string' || md5Hash === '') throw new Error('The storage upload response carried no MD5 checksum');
    return { size, checksum: `md5:${Buffer.from(md5Hash, 'base64').toString('hex')}` };
  };

  return {
    putFile: async (key, filePath, contentType) => {
      assertKey(key);
      return upload(key, createReadStream(filePath), contentType, {}, statSync(filePath).size);
    },
    putBytes: async (key, bytes, contentType, options) =>
      upload(key, Readable.from([Buffer.from(bytes)]), contentType, options, bytes.byteLength),
    putStream: async (key, source, contentType, options) => upload(key, source, contentType, options),
    get: async (key) => {
      const target = file(key);
      try {
        const [metadata] = await target.getMetadata();
        const [bytes] = await target.download();
        return {
          bytes: new Uint8Array(bytes),
          contentType: metadata.contentType ?? 'application/octet-stream',
          ...(metadata.cacheControl ? { cacheControl: metadata.cacheControl } : {}),
        };
      } catch (error: unknown) {
        if (isNotFound(error)) return undefined;
        throw error;
      }
    },
    delete: async (key) => {
      await file(key).delete({ ignoreNotFound: true });
    },
    exists: async (key) => (await file(key).exists())[0],
    list: async (prefix) => {
      const [files] = await bucket.getFiles({ prefix, autoPaginate: true });
      return files.map((found) => found.name).sort(byKey);
    },
  };
}

/**
 * The bucket through the official client, with Application Default Credentials (the Cloud Run service account; no
 * key files). The library is loaded only when the GCS driver is chosen.
 */
export async function openGcsBucket(name: string): Promise<GcsBucket> {
  const { Storage } = await import('@google-cloud/storage');
  return new Storage().bucket(name);
}
