import { createReadStream, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { assertObjectKey, type ObjectStore } from './object-store';

/** The parts of a `@google-cloud/storage` File the driver uses (a fake implements it in tests). */
export interface GcsFile {
  save: (data: Buffer, options: { contentType: string; resumable: boolean }) => Promise<void>;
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

  return {
    putFile: async (key, filePath, contentType) => {
      const target = file(key);
      const { size } = statSync(filePath);
      await pipeline(createReadStream(filePath), target.createWriteStream({ contentType, resumable: false }));
      return { size };
    },
    putBytes: async (key, bytes, contentType) => {
      await file(key).save(Buffer.from(bytes), { contentType, resumable: false });
      return { size: bytes.byteLength };
    },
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
