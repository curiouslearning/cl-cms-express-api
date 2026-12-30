// Pack extraction (spec 028, contracts/extract-pack.md): a ZIP on disk becomes files in the public content store under
// static/packs/<itemId>/files/, then its manifest.json; a language icon becomes static/icons/<itemId>.png. Independent of
// HTTP (no req/res, no AppError) so a background job can call it later (research R17). Throws domain errors only.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Transform, type Readable, type TransformCallback } from 'node:stream';
import {
  createV2Validator,
  iconPath as contentIconPath,
  packFilePath,
  packManifestPath,
  type PackFile,
  type PackManifest,
  type V2Validator,
} from '@/features/v2-format';
import type { Logger } from '@/shared/http/logging';
import { ObjectExistsError, type ObjectStore, type PutResult } from '@/shared/storage/object-store';
import { openZip, ZipEntryError, ZipReadError, type ZipEntry, type ZipReader } from '@/shared/zip/zip-reader';
import {
  classifyEntries,
  PACK_CACHE_CONTROL,
  packContentType,
  PackEntryError,
  packMessages,
  shownName,
  type PackLimits,
} from './content-items.pack-entries';
import { findIndexHtml, isRewriteCandidate, PACK_PATCH_VERSION, rewritePackFile } from './content-items.pack-rewrites';

export { PackEntryError } from './content-items.pack-entries';
export type { PackLimits } from './content-items.pack-entries';

/** An object already exists at a key this upload would write. That object is left unchanged and never deleted. */
export class PackConflictError extends Error {
  constructor() {
    super("This upload's files already exist in the content store. Upload again.");
    this.name = 'PackConflictError';
  }
}

/** A write failed, the store's checksum disagreed, or the manifest failed the spec 026 validator. */
export class PackStoreError extends Error {
  constructor(
    message: string,
    readonly entryName?: string,
  ) {
    super(message);
    this.name = 'PackStoreError';
  }
}

/** The stop signal fired (server shutdown): the extraction stopped and removed what it wrote. */
export class PackAbortedError extends Error {
  constructor() {
    super('The server is restarting. Upload again in a minute.');
    this.name = 'PackAbortedError';
  }
}

const storeMessage = (name: string): string => `Could not store "${shownName(name)}" from the ZIP. Nothing was kept; try again.`;
const MANIFEST_MESSAGE = "Could not store the pack's file list. Nothing was kept; try again.";
const ICON_MESSAGE = 'Could not store the icon. Nothing was kept; try again.';

/** Write slots (and clean-up delete slots) per extraction. */
export const PACK_WRITE_CONCURRENCY = 16;
/** Rewrite candidates held in memory whole at once. */
export const PACK_REWRITE_CONCURRENCY = 2;

export interface ExtractPackInput {
  /** The uploaded ZIP's temporary file: read, never moved or modified. */
  zipPath: string;
  itemId: string;
  version: number;
  store: Pick<ObjectStore, 'putStream' | 'putBytes' | 'delete'>;
  limits: PackLimits;
  /** Server shutdown only; never the client connection. */
  signal?: AbortSignal | undefined;
  /** Write slots, default 16 (also used for clean-up deletes). */
  concurrency?: number;
  /** Rewrite candidates buffered at once, default 2. */
  rewriteConcurrency?: number;
}

export interface ExtractedPack {
  manifest: PackManifest;
  /** Every content key written (the files, then the manifest), for the caller's clean-up. */
  keys: string[];
  /** 0-byte entries skipped (decision B). */
  skippedEmpty: string[];
  durationMs: number;
}

export interface ExtractPackDeps {
  now?: () => number;
  logger?: Pick<Logger, 'warn' | 'debug'>;
  /** The spec 026 validator (built per call when not given). */
  validator?: Pick<V2Validator, 'packManifest'>;
  /** Opens the ZIP (the yauzl adapter by default). */
  openZip?: (path: string) => Promise<ZipReader>;
}

const silent: Pick<Logger, 'warn' | 'debug'> = { warn: () => undefined, debug: () => undefined };

/** A FIFO counting semaphore: at most `permits` holders at once; later callers wait their turn. */
export interface Semaphore {
  run: <T>(task: () => Promise<T>) => Promise<T>;
}

export function createSemaphore(permits: number): Semaphore {
  let free = permits;
  const waiting: (() => void)[] = [];
  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else free += 1;
  };
  return {
    run: async (task) => {
      if (free > 0) free -= 1;
      else await new Promise<void>((resolve) => waiting.push(resolve));
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}

/**
 * Runs `work` over `items` with at most `limit` at once, in order. Once one fails, or `stop()` says so, no new item
 * starts; the ones in flight are awaited. Rejects with the first failure.
 */
export async function runPool<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
  stop: () => boolean = () => false,
): Promise<void> {
  const state: { next: number; failure?: { error: unknown } } = { next: 0 };
  const worker = async (): Promise<void> => {
    while (!state.failure && !stop() && state.next < items.length) {
      const item = items[state.next] as T;
      state.next += 1;
      try {
        await work(item);
      } catch (error: unknown) {
        state.failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (state.failure) throw state.failure.error;
}

/**
 * Deletes `keys` (the manifest first, awaited, so an interrupted clean-up never leaves a manifest pointing at missing
 * files), at most `concurrency` at once. A delete that fails is logged (`warn`) and skipped; this never throws.
 */
export async function deleteKeys(
  store: Pick<ObjectStore, 'delete'>,
  keys: readonly string[],
  { first, concurrency = PACK_WRITE_CONCURRENCY, logger = silent }: { first?: string | undefined; concurrency?: number; logger?: Pick<Logger, 'warn'> } = {},
): Promise<void> {
  const remove = async (key: string): Promise<void> => {
    try {
      await store.delete(key);
    } catch (error: unknown) {
      logger.warn('could not delete an object while cleaning up a failed upload', {
        key,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  if (first !== undefined && keys.includes(first)) await remove(first);
  await runPool(
    keys.filter((key) => key !== first),
    concurrency,
    remove,
  );
}

const hex = (algorithm: 'md5' | 'sha256', bytes: Uint8Array): string => createHash(algorithm).update(bytes).digest('hex');

/** The SHA-256 of a file, read as a stream (an uploaded ZIP may be 200 MB). */
export const sha256OfFile = async (path: string): Promise<string> => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
};

interface Hashes {
  size: number;
  md5: string;
  sha256: string;
}

/** Hashes (MD5, SHA-256) and counts the bytes that pass through. */
const hashingStream = (): { stream: Transform; result: () => Hashes } => {
  const md5 = createHash('md5');
  const sha256 = createHash('sha256');
  let size = 0;
  const stream = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      md5.update(chunk);
      sha256.update(chunk);
      size += chunk.byteLength;
      done(null, chunk);
    },
  });
  return { stream, result: () => ({ size, md5: md5.digest('hex'), sha256: sha256.digest('hex') }) };
};

const readAll = async (stream: Readable): Promise<Uint8Array> => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return new Uint8Array(Buffer.concat(chunks));
};

/** The store's checksum (`sha256:` on the local and memory drivers, `md5:` on GCS) must equal the API's (FR-015). */
const checksumMatches = (put: PutResult, hashes: Pick<Hashes, 'md5' | 'sha256'>): boolean => {
  const [algorithm, value] = put.checksum.split(':');
  if (algorithm === 'md5') return value === hashes.md5;
  if (algorithm === 'sha256') return value === hashes.sha256;
  return false;
};

/** Reader errors become editor messages: a refused name, a damaged entry, an unreadable ZIP. */
const readerError = (error: unknown): Error | undefined => {
  if (error instanceof ZipEntryError) {
    return new PackEntryError(
      error.reason === 'backslash' ? packMessages.forbiddenCharacters(error.entryName) : packMessages.outside(error.entryName),
      error.entryName,
    );
  }
  if (error instanceof ZipReadError) {
    if (error.reason === 'checksum' && error.entryName !== undefined) {
      return new PackEntryError(packMessages.damaged(error.entryName), error.entryName);
    }
    return new PackEntryError(packMessages.unreadable(), error.entryName);
  }
  return undefined;
};

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Extracts a ZIP into the content store (FR-001..FR-010, FR-013..FR-015, FR-017). Every entry is classified first; a
 * refused ZIP writes nothing. Files are streamed (hashed and CRC32-checked on the way), rewrite candidates buffered
 * (at most 2 at once), at most 16 writes at once, every write create-only and immutable. The manifest is validated and
 * written last. On a failure or a stop it waits for the writes in flight, deletes what it wrote (the manifest first;
 * never a key refused as "already exists") and throws. The ZIP is closed in every case.
 */
export async function extractPack(input: ExtractPackInput, deps: ExtractPackDeps = {}): Promise<ExtractedPack> {
  const { zipPath, itemId, version, store, limits, signal } = input;
  const concurrency = input.concurrency ?? PACK_WRITE_CONCURRENCY;
  const { now = Date.now, logger = silent, openZip: open = openZip } = deps;
  const started = now();
  const options = { ifAbsent: true, cacheControl: PACK_CACHE_CONTROL };
  const manifestKey = packManifestPath(itemId);

  let reader: ZipReader;
  try {
    reader = await open(zipPath);
  } catch (error: unknown) {
    throw readerError(error) ?? error;
  }

  /** Keys whose write started; and those of them refused because an object was already there. */
  const attempted: string[] = [];
  const refused = new Set<string>();
  const stopped = (): boolean => signal?.aborted === true;
  /** Set by the first failed write: from then on, no write starts (the pool stops, and so do waiting buffers). */
  const pool = { failed: false };
  const halted = (): boolean => pool.failed || stopped();
  const buffers = createSemaphore(input.rewriteConcurrency ?? PACK_REWRITE_CONCURRENCY);

  /** Runs one write of `name` at `key`: records the key first, maps store errors to domain errors. */
  const put = async (name: string | undefined, key: string, write: () => Promise<PutResult>, hashes: () => Hashes): Promise<Hashes> => {
    attempted.push(key);
    let result: PutResult;
    try {
      result = await write();
    } catch (error: unknown) {
      if (error instanceof ObjectExistsError) {
        refused.add(key);
        throw new PackConflictError();
      }
      throw readerError(error) ?? new PackStoreError(name === undefined ? MANIFEST_MESSAGE : storeMessage(name), name);
    }
    const computed = hashes();
    if (!checksumMatches(result, computed)) {
      throw new PackStoreError(name === undefined ? MANIFEST_MESSAGE : storeMessage(name), name);
    }
    return computed;
  };

  const writeEntry = async (entry: ZipEntry, indexRel: string, files: PackFile[]): Promise<void> => {
    const key = packFilePath(itemId, entry.name);
    const type = packContentType(entry.name);
    if (isRewriteCandidate(entry.name, indexRel)) {
      await buffers.run(async () => {
        if (halted()) return;
        let original: Uint8Array;
        try {
          original = await readAll(await reader.openEntry(entry));
        } catch (error: unknown) {
          throw readerError(error) ?? error;
        }
        if (halted()) return;
        const bytes = rewritePackFile(entry.name, indexRel, original) ?? original;
        const hashes = await put(entry.name, key, () => store.putBytes(key, bytes, type, options), () => ({
          size: bytes.byteLength,
          md5: hex('md5', bytes),
          sha256: hex('sha256', bytes),
        }));
        files.push({ path: entry.name, ...hashes });
      });
      return;
    }
    let source: Readable;
    try {
      source = await reader.openEntry(entry);
    } catch (error: unknown) {
      throw readerError(error) ?? error;
    }
    if (halted()) {
      // Another write failed (or the server is stopping) while this entry was being opened: drop it unread.
      source.on('error', () => undefined);
      source.resume();
      return;
    }
    const hashing = hashingStream();
    source.on('error', (error: Error) => hashing.stream.destroy(error));
    // A write that stops early closes `hashing`; the reader then drains and releases the entry (see zip-reader.ts).
    hashing.stream.on('close', () => {
      if (!source.readableEnded) source.unpipe(hashing.stream);
      source.resume();
    });
    source.pipe(hashing.stream);
    const hashes = await put(entry.name, key, () => store.putStream(key, hashing.stream, type, options), hashing.result);
    files.push({ path: entry.name, ...hashes });
  };

  try {
    let entries: ZipEntry[];
    try {
      entries = await reader.entries();
    } catch (error: unknown) {
      throw readerError(error) ?? error;
    }
    const { kept, skippedEmpty } = classifyEntries(entries, itemId, limits);
    for (const name of skippedEmpty) logger.debug('skipped an empty file of a pack', { itemId, name });
    const indexRel = findIndexHtml(kept.map((entry) => entry.name)) ?? '';
    const ordered = [...kept].sort((a, b) => byPath(a.name, b.name));
    const files: PackFile[] = [];

    try {
      if (stopped()) throw new PackAbortedError();
      await runPool(
        ordered,
        concurrency,
        async (entry) => {
          try {
            await writeEntry(entry, indexRel, files);
          } catch (error: unknown) {
            pool.failed = true;
            throw error;
          }
        },
        halted,
      );
      if (stopped()) throw new PackAbortedError();

      files.sort((a, b) => byPath(a.path, b.path));
      const manifest: PackManifest = {
        itemId,
        version,
        patchVersion: PACK_PATCH_VERSION,
        indexRel,
        files,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
      };
      const check = (deps.validator ?? createV2Validator()).packManifest(manifest);
      if (!check.valid) throw new PackStoreError(MANIFEST_MESSAGE);
      const json = new Uint8Array(Buffer.from(JSON.stringify(manifest), 'utf8'));
      await put(undefined, manifestKey, () => store.putBytes(manifestKey, json, 'application/json', options), () => ({
        size: json.byteLength,
        md5: hex('md5', json),
        sha256: hex('sha256', json),
      }));
      return { manifest, keys: [...attempted], skippedEmpty, durationMs: now() - started };
    } catch (error: unknown) {
      await deleteKeys(
        store,
        attempted.filter((key) => !refused.has(key)),
        { first: manifestKey, concurrency, logger },
      );
      throw error;
    }
  } finally {
    reader.close();
  }
}

/**
 * Copies a language pack's PNG icon to `static/icons/<itemId>.png` (create-only, immutable) and returns its size and
 * SHA-256 for the item row and the language file (spec 026 FR-004). The caller records the key before calling and
 * owns its clean-up.
 */
export async function storePackIcon(input: {
  iconPath: string;
  itemId: string;
  store: Pick<ObjectStore, 'putBytes' | 'delete'>;
}): Promise<{ key: string; size: number; sha256: string }> {
  const key = contentIconPath(input.itemId);
  const bytes = new Uint8Array(await readFile(input.iconPath));
  const hashes = { md5: hex('md5', bytes), sha256: hex('sha256', bytes) };
  let result: PutResult;
  try {
    result = await input.store.putBytes(key, bytes, 'image/png', { ifAbsent: true, cacheControl: PACK_CACHE_CONTROL });
  } catch (error: unknown) {
    if (error instanceof ObjectExistsError) throw new PackConflictError();
    throw new PackStoreError(ICON_MESSAGE);
  }
  if (!checksumMatches(result, hashes)) throw new PackStoreError(ICON_MESSAGE);
  return { key, size: bytes.byteLength, sha256: hashes.sha256 };
}
