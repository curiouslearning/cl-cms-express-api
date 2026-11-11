import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { CRC32C, type Storage } from '@google-cloud/storage';

export interface FakeGcsTransportObject {
  bytes: Buffer;
  contentType: string | undefined;
  /** The `uploadType` the client asked for (`multipart` is the single-request upload). */
  uploadType: string | undefined;
}

export interface FakeGcsTransport {
  /** Objects by `<bucket>/<name>`. */
  objects: Map<string, FakeGcsTransportObject>;
  /** Leave `md5Hash` out of upload responses (as Cloud Storage does for a composite object). */
  options: { omitMd5: boolean };
}

/** What the client hands its transport for a single-request upload (`util.makeWritableStream`). */
interface UploadRequest {
  method?: string;
  uri: string;
  qs?: { uploadType?: string; name?: string };
  multipart?: [{ body: string }, { 'Content-Type': string; body: Readable }];
}

type Respond = (error: Error | null, body?: unknown, response?: unknown) => void;

const readAll = async (stream: Readable): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
};

/**
 * Replaces the real client's HTTP transport (`storage.makeAuthenticatedRequest`, the one function under every API call)
 * with an in-memory Cloud Storage that answers a single-request upload as GCS does: the object resource, with
 * `md5Hash` and `crc32c` in base64. Everything above it (Storage, Bucket, File.createWriteStream, the upload stream's
 * events, the client's integrity check) is the real `@google-cloud/storage` code. The transport is stubbed rather than
 * served over HTTP because the client's `teeny-request` loads `node-fetch` with a dynamic `import()`, which Jest's
 * CommonJS runtime refuses. Any other call fails, so a test notices when the driver starts using one.
 */
export function installFakeGcsTransport(storage: Storage): FakeGcsTransport {
  const objects = new Map<string, FakeGcsTransportObject>();
  const options = { omitMd5: false };
  const upload = async (request: UploadRequest): Promise<unknown> => {
    const bucket = /\/upload\/storage\/v1\/b\/([^/]+)\/o$/.exec(request.uri)?.[1];
    const name = request.qs?.name;
    const [metadataPart, mediaPart] = request.multipart ?? [];
    if (request.method !== 'POST' || !bucket || !name || !metadataPart || !mediaPart) {
      throw Object.assign(new Error(`Not faked: ${request.method ?? 'GET'} ${request.uri}`), { code: 501 });
    }
    const metadata = JSON.parse(metadataPart.body) as { contentType?: string };
    const bytes = await readAll(mediaPart.body);
    const crc32c = new CRC32C();
    crc32c.update(bytes);
    objects.set(`${bucket}/${name}`, {
      bytes,
      contentType: metadata.contentType,
      uploadType: request.qs?.uploadType,
    });
    return {
      kind: 'storage#object',
      bucket,
      name,
      generation: '1',
      contentType: metadata.contentType,
      size: String(bytes.length),
      crc32c: crc32c.toString(),
      ...(options.omitMd5 ? {} : { md5Hash: createHash('md5').update(bytes).digest('base64') }),
    };
  };
  const transport = (request: UploadRequest, respond: Respond): void => {
    upload(request).then(
      (body) => {
        respond(null, body, { statusCode: 200, body });
      },
      (error: unknown) => {
        respond(error as Error);
      },
    );
  };
  Object.assign(storage, { makeAuthenticatedRequest: transport });
  return { objects, options };
}
