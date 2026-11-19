import { Transform, type Readable, type TransformCallback } from 'node:stream';
import { crc32 } from 'node:zlib';
import yauzl, { type Entry, type ZipFile } from 'yauzl';

/** One entry of a ZIP's central directory: metadata only, read before any data. */
export interface ZipEntry {
  name: string;
  uncompressedSize: number;
  crc32: number;
  isEncrypted: boolean;
  isSymlink: boolean;
}

export type ZipEntryReason = 'backslash' | 'absolute' | 'parent';

/**
 * An entry name the reader refuses for the whole archive: a `\`, an absolute path (`/x`, `C:x`) or a `..` segment.
 * `entryName` is the entry's name as stored (not `name`, which every `Error` already uses for its class).
 */
export class ZipEntryError extends Error {
  constructor(
    readonly entryName: string,
    readonly reason: ZipEntryReason,
  ) {
    super(`ZIP entry "${entryName}" is refused (${reason})`);
    this.name = 'ZipEntryError';
  }
}

/** The ZIP (or one of its entries, when `entryName` is set) cannot be read: truncated, corrupt, encrypted, bad CRC32. */
export class ZipReadError extends Error {
  constructor(
    message: string,
    readonly entryName?: string,
    readonly reason: 'unreadable' | 'checksum' = 'unreadable',
  ) {
    super(message);
    this.name = 'ZipReadError';
  }
}

export interface ZipReader {
  /** Every entry of the central directory, in directory order. Call once. */
  entries: () => Promise<ZipEntry[]>;
  /** Streams one entry's bytes; the stream fails with `ZipReadError` when they do not match the entry's CRC32. */
  openEntry: (entry: ZipEntry) => Promise<Readable>;
  /** Releases the file once every open entry stream has ended. Idempotent. */
  close: () => void;
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const MADE_ON_UNIX = 3;

const isSymlink = (entry: Entry): boolean =>
  entry.versionMadeBy >>> 8 === MADE_ON_UNIX && ((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK;

/** yauzl refuses bad names for the whole archive with these fixed message prefixes (yauzl 3.4.0 `validateFileName`). */
const NAME_ERRORS: readonly [string, ZipEntryReason][] = [
  ['invalid characters in fileName: ', 'backslash'],
  ['absolute path: ', 'absolute'],
  ['invalid relative path: ', 'parent'],
];

const toReaderError = (error: unknown): Error => {
  const message = error instanceof Error ? error.message : String(error);
  for (const [prefix, reason] of NAME_ERRORS) {
    if (message.startsWith(prefix)) return new ZipEntryError(message.slice(prefix.length), reason);
  }
  return new ZipReadError(`The ZIP cannot be read: ${message}`);
};

/** Folds every chunk into a running CRC32 and fails at the end when it differs from the central directory's. */
const crc32Check = (entry: ZipEntry): Transform => {
  let running = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      running = crc32(chunk, running);
      done(null, chunk);
    },
    flush(done: TransformCallback) {
      if (running >>> 0 === entry.crc32 >>> 0) done();
      else done(new ZipReadError(`ZIP entry "${entry.name}" fails its checksum`, entry.name, 'checksum'));
    },
  });
};

const openFile = (path: string): Promise<ZipFile> =>
  new Promise((resolve, reject) => {
    yauzl.open(
      path,
      { lazyEntries: true, autoClose: false, strictFileNames: true, decodeStrings: true, validateEntrySizes: true },
      (error, zipfile) => {
        if (error) reject(toReaderError(error));
        else resolve(zipfile);
      },
    );
  });

/**
 * Opens a ZIP on disk for random access: the central directory is read first, then any entry can be streamed on its
 * own (several at once). Nothing is extracted to disk and only the streamed chunks are held in memory.
 */
export async function openZip(path: string): Promise<ZipReader> {
  const zipfile = await openFile(path);
  const raw = new Map<ZipEntry, Entry>();

  const entries = (): Promise<ZipEntry[]> =>
    new Promise((resolve, reject) => {
      const list: ZipEntry[] = [];
      zipfile.on('entry', (entry: Entry) => {
        const item: ZipEntry = {
          name: entry.fileName,
          uncompressedSize: entry.uncompressedSize,
          crc32: entry.crc32,
          isEncrypted: entry.isEncrypted(),
          isSymlink: isSymlink(entry),
        };
        raw.set(item, entry);
        list.push(item);
        zipfile.readEntry();
      });
      zipfile.once('end', () => {
        resolve(list);
      });
      zipfile.once('error', (error: unknown) => {
        reject(toReaderError(error));
      });
      zipfile.readEntry();
    });

  const openEntry = (entry: ZipEntry): Promise<Readable> => {
    const source = raw.get(entry);
    if (!source) return Promise.reject(new Error(`Unknown ZIP entry "${entry.name}"`));
    if (entry.isEncrypted) {
      return Promise.reject(new ZipReadError(`ZIP entry "${entry.name}" is encrypted`, entry.name));
    }
    return new Promise((resolve, reject) => {
      zipfile.openReadStream(source, (error, stream) => {
        if (error) {
          reject(new ZipReadError(`ZIP entry "${entry.name}" cannot be read: ${error.message}`, entry.name));
          return;
        }
        const checked = crc32Check(entry);
        stream.on('error', (streamError: Error) => {
          checked.destroy(
            new ZipReadError(`ZIP entry "${entry.name}" cannot be read: ${streamError.message}`, entry.name),
          );
        });
        // A consumer that stops early (a refused write) closes `checked`. yauzl 3.4.0's file read stream must not be
        // destroyed then: a read still queued would dereference its released file handle and throw. So the rest of
        // the entry is drained and dropped instead; the file is released when the entry ends.
        checked.on('close', () => {
          if (stream.readableEnded || stream.destroyed) return;
          stream.unpipe(checked);
          stream.on('error', () => undefined);
          stream.resume();
        });
        stream.pipe(checked);
        resolve(checked);
      });
    });
  };

  return {
    entries,
    openEntry,
    close: () => {
      zipfile.close();
    },
  };
}
