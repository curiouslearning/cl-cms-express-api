import { createWriteStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import busboy from 'busboy';
import type { Request } from 'express';
import { BadRequestError, PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError, type ValidationIssue } from './errors';
import { hasNul, MAX_NUL_PLACES, NUL_FILE_NAME_MESSAGE, NUL_IN_BODY, NUL_MESSAGE } from './nul';

export interface MultipartLimits {
  /** Accepted file fields and the byte limit of each; any other file field is refused. */
  files: Record<string, number>;
  /** Maximum number of non-file fields (default 30). */
  maxFields?: number;
  /** Maximum bytes per non-file field (default 64 kB). */
  maxFieldSize?: number;
  /** Where temporary directories are created (default: the OS temp directory). */
  tempRoot?: string;
}

export interface UploadedFile {
  field: string;
  /** Temporary file; removed by `cleanup()`. */
  path: string;
  size: number;
  originalName: string;
  mimeType: string;
  /** The first bytes, for magic-number checks without reopening the file. */
  head: Uint8Array;
}

export interface ParsedMultipart {
  fields: Record<string, string>;
  files: Record<string, UploadedFile>;
  /** Deletes every temporary file. Always call it, on success and on failure. */
  cleanup: () => Promise<void>;
}

/** Enough for every magic number checked: a WAV header needs 12. */
const HEAD_BYTES = 12;

/**
 * Parses `multipart/form-data`, streaming each file to a temporary file so an upload is never held in
 * memory whole. Limits map to 413; a non-multipart body to 415; unexpected or malformed parts to 400.
 */
export function parseMultipart(req: Request, limits: MultipartLimits): Promise<ParsedMultipart> {
  const contentType = req.header('content-type') ?? '';
  if (!/^multipart\/form-data\b/i.test(contentType)) {
    return Promise.reject(new UnsupportedMediaTypeError('Uploads must be sent as multipart/form-data'));
  }

  const dir = mkdtempSync(path.join(limits.tempRoot ?? tmpdir(), 'cl-upload-'));
  const cleanup = (): Promise<void> => {
    rmSync(dir, { recursive: true, force: true });
    return Promise.resolve();
  };
  const largest = Math.max(...Object.values(limits.files));

  return new Promise<ParsedMultipart>((resolve, reject) => {
    const fields: Record<string, string> = {};
    const files: Record<string, UploadedFile> = {};
    const writes: Promise<void>[] = [];
    /** Open streams, destroyed when the client goes away so every write settles. */
    const open: { stream: NodeJS.ReadableStream & { destroy: (error?: Error) => void }; out: { destroy: () => void } }[] = [];
    let failure: Error | undefined;
    let settled = false;
    // U+0000 in a text field or a file name (Git Issue #149): Postgres text cannot hold it, and the mount's NUL check
    // sees no multipart body. Refused once the body is read, after any other failure, so the files are removed as usual.
    const nulPlaces: ValidationIssue[] = [];

    const fail = (error: Error): void => {
      failure ??= error;
    };
    const noteNul = (place: ValidationIssue): void => {
      if (nulPlaces.length < MAX_NUL_PLACES) nulPlaces.push(place);
    };

    const finish = (): void => {
      if (settled) return;
      settled = true;
      void Promise.allSettled(writes).then(() => {
        const error = failure ?? (nulPlaces.length > 0 ? new ValidationError(NUL_IN_BODY, nulPlaces) : undefined);
        if (error) {
          void cleanup().then(() => {
            reject(error);
          });
        } else {
          resolve({ fields, files, cleanup });
        }
      });
    };

    let parser: busboy.Busboy;
    try {
      parser = busboy({
        headers: req.headers,
        limits: {
          fileSize: largest + 1,
          files: Object.keys(limits.files).length,
          fields: limits.maxFields ?? 30,
          fieldSize: limits.maxFieldSize ?? 64 * 1024,
        },
      });
    } catch {
      void cleanup().then(() => {
        reject(new UnsupportedMediaTypeError('Malformed multipart/form-data request'));
      });
      return;
    }

    parser.on('field', (name, value, info) => {
      if (info.valueTruncated) fail(new PayloadTooLargeError(`Field "${name}" is too long`));
      if (hasNul(value)) noteNul({ path: [name], message: NUL_MESSAGE });
      fields[name] = value;
    });

    parser.on('file', (field, stream, info) => {
      if (hasNul(info.filename)) noteNul({ path: [field], message: NUL_FILE_NAME_MESSAGE });
      const limit = limits.files[field];
      if (limit === undefined || field in files) {
        fail(new BadRequestError(limit === undefined ? `Unexpected file field "${field}"` : `Duplicate file field "${field}"`));
        stream.resume();
        return;
      }
      const target = path.join(dir, `${String(Object.keys(files).length)}-${field}`);
      const out = createWriteStream(target);
      const file: UploadedFile = {
        field,
        path: target,
        size: 0,
        originalName: info.filename,
        mimeType: info.mimeType,
        head: new Uint8Array(0),
      };
      files[field] = file;
      open.push({ stream, out });

      stream.on('data', (chunk: Buffer) => {
        if (file.head.byteLength < HEAD_BYTES) {
          file.head = new Uint8Array(Buffer.concat([file.head, chunk.subarray(0, HEAD_BYTES - file.head.byteLength)]));
        }
        file.size += chunk.byteLength;
        if (file.size > limit) {
          fail(new PayloadTooLargeError(`"${field}" is larger than ${String(limit)} bytes`));
          stream.unpipe(out);
          stream.resume();
          out.end();
        }
      });
      writes.push(
        new Promise<void>((done) => {
          out.on('close', () => {
            done();
          });
          out.on('error', (error) => {
            fail(error);
            done();
          });
        }),
      );
      stream.pipe(out);
    });

    parser.on('filesLimit', () => {
      fail(new BadRequestError('Too many files in the upload'));
    });
    parser.on('fieldsLimit', () => {
      fail(new BadRequestError('Too many fields in the upload'));
    });
    parser.on('error', (error: Error) => {
      fail(new BadRequestError(`Malformed upload: ${error.message}`));
      finish();
    });
    parser.on('close', finish);
    // A client that disconnects mid-body: busboy never closes, so tear the streams down ourselves.
    // Destroying the write streams settles `writes`, and `finish` then deletes the temporary files.
    const interrupted = (): void => {
      if (settled || req.complete) return;
      fail(new BadRequestError('The upload was interrupted'));
      for (const { stream, out } of open) {
        stream.unpipe();
        stream.destroy();
        out.destroy();
      }
      req.unpipe(parser);
      parser.destroy();
      finish();
    };
    req.on('aborted', interrupted);
    req.on('close', interrupted);

    req.pipe(parser);
  });
}
