import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import type { GcsBucket, GcsFile } from '@/shared/storage/gcs-object-store';

export interface FakeGcsObject {
  bytes: Buffer;
  contentType: string | undefined;
  /** How it was written: one `save` request or a write stream. */
  via: 'stream';
}

/** An in-memory stand-in for a bucket: the subset of the client the driver uses, with GCS's 404 errors. */
export function fakeGcsBucket(
  objects: Map<string, FakeGcsObject>,
  failures: { readCode?: number },
  reads: { downloads: number } = { downloads: 0 },
): GcsBucket {
  const notFound = (): Error => Object.assign(new Error('No such object'), { code: 404 });
  return {
    file: (name): GcsFile => ({
      createWriteStream: ({ contentType }) => {
        const chunks: Buffer[] = [];
        const stream = new Writable({
          write(chunk: Buffer, _encoding, done) {
            chunks.push(chunk);
            done();
          },
          final(done) {
            const bytes = Buffer.concat(chunks);
            objects.set(name, { bytes, contentType, via: 'stream' });
            // The upload response carries the object resource, with the MD5 in base64 (as the real client emits).
            stream.emit('metadata', { md5Hash: createHash('md5').update(bytes).digest('base64') });
            done();
          },
        });
        return stream;
      },
      download: () => {
        reads.downloads += 1;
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
