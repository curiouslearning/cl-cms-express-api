import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import type { GcsBucket, GcsFile, GcsWriteOptions } from '@/shared/storage/gcs-object-store';

export interface FakeGcsObject {
  bytes: Buffer;
  contentType: string | undefined;
  cacheControl?: string;
  /** How it was written: one `save` request or a write stream. */
  via: 'stream';
}

/** An in-memory stand-in for a bucket: the subset of the client the driver uses, with GCS's 404 errors. */
export function fakeGcsBucket(
  objects: Map<string, FakeGcsObject>,
  failures: { readCode?: number },
  reads: { downloads: number } = { downloads: 0 },
  writes: GcsWriteOptions[] = [],
  prefixes: string[] = [],
): GcsBucket {
  const notFound = (): Error => Object.assign(new Error('No such object'), { code: 404 });
  return {
    getFiles: ({ prefix }) => {
      prefixes.push(prefix);
      return Promise.resolve([[...objects.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name }))]);
    },
    file: (name): GcsFile => {
      // A fresh File knows nothing about its object until a call fills this in (as in the real client).
      let metadata: { md5Hash?: string } = {};
      return {
        get metadata() {
          return metadata;
        },
        createWriteStream: (options) => {
          writes.push(options);
          const { contentType, metadata: written, preconditionOpts } = options;
          const chunks: Buffer[] = [];
          const stream = new Writable({
            write(chunk: Buffer, _encoding, done) {
              chunks.push(chunk);
              done();
            },
            final(done) {
              const bytes = Buffer.concat(chunks);
              // Like GCS: `ifGenerationMatch: 0` fails with 412 when the object exists, and leaves it unchanged.
              if (preconditionOpts?.ifGenerationMatch === 0 && objects.has(name)) {
                done(Object.assign(new Error('Precondition Failed'), { code: 412 }));
                return;
              }
              objects.set(name, {
                bytes,
                contentType,
                via: 'stream',
                ...(written?.cacheControl === undefined ? {} : { cacheControl: written.cacheControl }),
              });
              // Like `@google-cloud/storage` 8.3.0: the upload response (the object resource, with the MD5 in base64)
              // becomes the File's metadata before the stream finishes, and no `metadata` event reaches the caller.
              metadata = { md5Hash: createHash('md5').update(bytes).digest('base64') };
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
          return object
            ? Promise.resolve([{ contentType: object.contentType, cacheControl: object.cacheControl }])
            : Promise.reject(notFound());
        },
        exists: () => Promise.resolve([objects.has(name)]),
        delete: ({ ignoreNotFound }) => {
          if (!objects.delete(name) && !ignoreNotFound) return Promise.reject(notFound());
          return Promise.resolve();
        },
      };
    },
  };
}
