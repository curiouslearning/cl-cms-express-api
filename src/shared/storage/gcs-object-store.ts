import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { assertObjectKey, type ObjectStore, type PutResult } from './object-store';

/** The parts of a `@google-cloud/storage` File the driver uses (a fake implements it in tests). */
export interface GcsFile {
  /** The stream emits `metadata` (the stored object's resource, with `md5Hash` in base64) when the upload completes. */
  createWriteStream: (options: { contentType: string; resumable: boolean }) => NodeJS.WritableStream;
  download: () => Promise<[Buffer]>;
  getMetadata: () => Promise<[{ contentType?: string | undefined }, ...unknown[]]>;
  exists: () => Promise<[boolean]>;
  delete: (options: { ignoreNotFound: boolean }) => Promise<unknown>;
}

/** The parts of a `@google-cloud/storage` Bucket the driver uses. */
export interface GcsBucket {
  file: (name: string) => GcsFile;
}

/** True for the API's "no such object" answer. */
const isNotFound = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 404;

/**
 * ObjectStore over a Google Cloud Storage bucket (`OBJECT_STORE_DRIVER=gcs`). Keys are object names; the content
 * type is the object's metadata. Uploads are single requests (not resumable): files are small (5 MB phonics, the
 * content ZIP limit is the largest).
 */
export function createGcsObjectStore(bucket: GcsBucket): ObjectStore {
  const file = (key: string): GcsFile => {
    assertObjectKey(key);
    return bucket.file(key);
  };

  /** One non-resumable upload; the checksum is the MD5 in the upload response, so nothing is read back. */
  const upload = async (target: GcsFile, source: Readable, size: number, contentType: string): Promise<PutResult> => {
    const sink = target.createWriteStream({ contentType, resumable: false });
    let md5Hash: unknown;
    sink.once('metadata', (metadata: { md5Hash?: unknown }) => {
      md5Hash = metadata.md5Hash;
    });
    await pipeline(source, sink);
    if (typeof md5Hash !== 'string' || md5Hash === '') throw new Error('The storage upload response carried no MD5 checksum');
    return { size, checksum: `md5:${Buffer.from(md5Hash, 'base64').toString('hex')}` };
  };

  return {
    putFile: async (key, filePath, contentType) =>
      upload(file(key), createReadStream(filePath), statSync(filePath).size, contentType),
    putBytes: async (key, bytes, contentType) =>
      upload(file(key), Readable.from([Buffer.from(bytes)]), bytes.byteLength, contentType),
    get: async (key) => {
      const target = file(key);
      try {
        const [metadata] = await target.getMetadata();
        const [bytes] = await target.download();
        return { bytes: new Uint8Array(bytes), contentType: metadata.contentType ?? 'application/octet-stream' };
      } catch (error: unknown) {
        if (isNotFound(error)) return undefined;
        throw error;
      }
    },
    delete: async (key) => {
      await file(key).delete({ ignoreNotFound: true });
    },
    exists: async (key) => (await file(key).exists())[0],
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
