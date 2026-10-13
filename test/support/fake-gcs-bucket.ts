import { Writable } from 'node:stream';
import type { GcsBucket, GcsFile } from '@/shared/storage/gcs-object-store';

export interface FakeGcsObject {
  bytes: Buffer;
  contentType: string | undefined;
  /** How it was written: one `save` request or a write stream. */
  via: 'save' | 'stream';
}

/** An in-memory stand-in for a bucket: the subset of the client the driver uses, with GCS's 404 errors. */
export function fakeGcsBucket(objects: Map<string, FakeGcsObject>, failures: { readCode?: number }): GcsBucket {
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
