// Which ZIP entries become pack files (spec 028 FR-005..FR-007, FR-009, FR-019; data-model.md "Entry classification").
// Everything here runs on the ZIP's central directory before the first write, so a bad ZIP is refused with no write.
import { PACK_FILE_PATH_PATTERN, packFilePath } from '@/features/v2-format';
import type { ZipEntry } from '@/shared/zip/zip-reader';

/** Every pack file, pack manifest and icon is immutable per item id. */
export const PACK_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** Size and count limits of one pack (decision C): settings `PACK_MAX_FILES` and `PACK_MAX_BYTES`. */
export interface PackLimits {
  maxFiles: number;
  maxBytes: number;
}

/** 2000 files and 300 MiB: deliberately low (about 3× and 5× the largest measured POC pack), raised by setting. */
export const DEFAULT_PACK_LIMITS: PackLimits = { maxFiles: 2000, maxBytes: 314_572_800 };

/** The entry metadata the rules read (the ZIP reader's `ZipEntry`). */
export type PackEntry = Pick<ZipEntry, 'name' | 'uncompressedSize' | 'isEncrypted' | 'isSymlink'>;

/** A ZIP the upload refuses: the message tells the editor what to fix (names the entry, never internal keys). */
export class PackEntryError extends Error {
  constructor(
    message: string,
    readonly entryName?: string,
  ) {
    super(message);
    this.name = 'PackEntryError';
  }
}

export type EntryOutcome =
  | { outcome: 'keep' }
  | { outcome: 'skip'; reason: 'folder' | 'clutter' | 'empty' }
  | { outcome: 'refuse'; message: string };

const MAX_SEGMENT_BYTES = 255;
const MAX_KEY_BYTES = 1024;
const CLUTTER_FILES = new Set(['.DS_Store', 'Thumbs.db']);
const PACK_FILE_PATH = new RegExp(PACK_FILE_PATH_PATTERN, 'u');
// eslint-disable-next-line no-control-regex -- control characters are exactly what this rule looks for
const FORBIDDEN_CHARACTERS = /[\\?#\u0000-\u001f\u007f-\u009f]/u;
const MIB = 1024 * 1024;

/** `2450` → `2 450` (the editor messages group thousands with a space). */
const count = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** `412 MiB`, or `101 bytes` below one MiB. A size over a limit is rounded up so it never reads as the limit. */
const size = (bytes: number, round: (n: number) => number): string =>
  bytes < MIB ? `${count(bytes)} bytes` : `${count(round(bytes / MIB))} MiB`;

const utf8Length = (text: string): number => Buffer.byteLength(text, 'utf8');

/** The most characters of an entry name an editor message shows (the CMS toast is short). */
const MAX_SHOWN_NAME = 80;

/**
 * An entry name as messages show it: whole when short, else its start and end around "…" (80 characters at most), so
 * an over-long name stays recognisable in a 2.6 s toast (QA D5).
 */
export const shownName = (name: string): string => {
  const chars = Array.from(name);
  if (chars.length <= MAX_SHOWN_NAME) return name;
  const head = Math.ceil((MAX_SHOWN_NAME - 1) / 2);
  const tail = MAX_SHOWN_NAME - 1 - head;
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - tail).join('')}`;
};

/** Editor messages (research R15): short, say what to fix, name the entry (shortened by `shownName`). */
export const packMessages = {
  forbiddenCharacters: (name: string) => `ZIP entry "${shownName(name)}": file names can't contain \\ ? # or control characters.`,
  emptySegment: (name: string) =>
    `ZIP entry "${shownName(name)}": a folder or file name is empty or only dots. Rename it and upload again.`,
  outside: (name: string) => `ZIP entry "${shownName(name)}" points outside the pack. Remove it and upload again.`,
  symlink: (name: string) => `ZIP entry "${shownName(name)}" is a shortcut (symbolic link). Replace it with the real file.`,
  encrypted: (name: string) => `ZIP entry "${shownName(name)}" is password-protected. Make the ZIP without a password.`,
  segmentTooLong: (name: string) =>
    `ZIP entry "${shownName(name)}": a folder or file name is longer than 255 bytes. Shorten it and upload again.`,
  pathTooLong: (name: string) => `ZIP entry "${shownName(name)}": the path is too long. Shorten it and upload again.`,
  duplicate: (name: string) => `ZIP entry "${shownName(name)}" appears twice. Make the ZIP again.`,
  fileAndFolder: (name: string) => `"${shownName(name)}" is both a file and a folder in the ZIP. Rename one and upload again.`,
  unicodeClash: (name: string) =>
    `Two files have the same name in different Unicode forms: "${shownName(name)}". Rename one and upload again.`,
  caseClash: (first: string, second: string) =>
    `Two files differ only by upper/lower case: "${shownName(first)}" and "${shownName(second)}". Rename one and upload again.`,
  tooManyFiles: (files: number, limit: number) =>
    `The ZIP has ${count(files)} files; the limit is ${count(limit)} (setting PACK_MAX_FILES).`,
  tooManyBytes: (bytes: number, limit: number) =>
    `The ZIP unpacks to ${size(bytes, Math.ceil)}; the limit is ${size(limit, Math.round)} (setting PACK_MAX_BYTES).`,
  noFiles: () => 'The ZIP has no files to install.',
  damaged: (name: string) => `The ZIP is damaged ("${shownName(name)}" fails its checksum). Make the ZIP again.`,
  unreadable: () => 'The ZIP cannot be read. Make the ZIP again.',
} as const;

/**
 * One entry on its own, first matching rule wins: folder, `__MACOSX`, clutter (skip) → symbolic link, encrypted, the
 * spec 026 path rule, length limits (refuse) → 0 bytes (skip, decision B) → keep. Symbolic links are refused before the
 * 0-byte skip. Absolute names, `..` segments and `\` never get here: the ZIP reader refuses the whole archive.
 */
export function classifyEntry(entry: PackEntry, itemId: string): EntryOutcome {
  const { name } = entry;
  const segments = name.split('/');
  if (name.endsWith('/')) return { outcome: 'skip', reason: 'folder' };
  if (segments[0] === '__MACOSX') return { outcome: 'skip', reason: 'clutter' };
  if (CLUTTER_FILES.has(segments.at(-1) ?? '')) return { outcome: 'skip', reason: 'clutter' };
  if (entry.isSymlink) return { outcome: 'refuse', message: packMessages.symlink(name) };
  if (entry.isEncrypted) return { outcome: 'refuse', message: packMessages.encrypted(name) };
  if (!PACK_FILE_PATH.test(name)) {
    const message = FORBIDDEN_CHARACTERS.test(name) ? packMessages.forbiddenCharacters(name) : packMessages.emptySegment(name);
    return { outcome: 'refuse', message };
  }
  if (segments.some((segment) => utf8Length(segment) > MAX_SEGMENT_BYTES)) {
    return { outcome: 'refuse', message: packMessages.segmentTooLong(name) };
  }
  if (utf8Length(packFilePath(itemId, name)) > MAX_KEY_BYTES) return { outcome: 'refuse', message: packMessages.pathTooLong(name) };
  if (entry.uncompressedSize === 0) return { outcome: 'skip', reason: 'empty' };
  return { outcome: 'keep' };
}

export interface ClassifiedEntries<E extends PackEntry> {
  /** The entries to store, in ZIP order. */
  kept: E[];
  /** Names of the 0-byte files skipped (decision B). */
  skippedEmpty: string[];
}

/**
 * Classifies every entry, then checks the kept ones together: duplicate names, names equal after lower-casing and
 * Unicode NFC (decision D, every store), the file count and declared unpacked size (decision C), at least one file.
 * Throws `PackEntryError` on the first problem.
 */
export function classifyEntries<E extends PackEntry>(
  entries: readonly E[],
  itemId: string,
  limits: PackLimits,
): ClassifiedEntries<E> {
  const kept: E[] = [];
  const skippedEmpty: string[] = [];
  const names = new Set<string>();
  for (const entry of entries) {
    const result = classifyEntry(entry, itemId);
    if (result.outcome === 'refuse') throw new PackEntryError(result.message, entry.name);
    if (result.outcome === 'skip') {
      if (result.reason === 'empty') skippedEmpty.push(entry.name);
      continue;
    }
    if (names.has(entry.name)) throw new PackEntryError(packMessages.duplicate(entry.name), entry.name);
    names.add(entry.name);
    kept.push(entry);
  }

  const folded = new Map<string, string>();
  for (const { name } of kept) {
    const key = name.normalize('NFC').toLowerCase();
    const earlier = folded.get(key);
    if (earlier !== undefined) {
      // Equal once normalised: only the Unicode form differs (é as one character or e + accent), so both look the same.
      const message =
        earlier.normalize('NFC') === name.normalize('NFC') ? packMessages.unicodeClash(earlier) : packMessages.caseClash(earlier, name);
      throw new PackEntryError(message, name);
    }
    folded.set(key, name);
  }

  // A file `a` and a file `a/b.png` cannot both exist on a device (or in the local store): refused, with the same
  // folding as the case clash (QA D2).
  for (const { name } of kept) {
    const segments = name.split('/');
    for (let depth = 1; depth < segments.length; depth += 1) {
      const file = folded.get(segments.slice(0, depth).join('/').normalize('NFC').toLowerCase());
      if (file !== undefined) throw new PackEntryError(packMessages.fileAndFolder(file), file);
    }
  }

  if (kept.length > limits.maxFiles) throw new PackEntryError(packMessages.tooManyFiles(kept.length, limits.maxFiles));
  const declared = kept.reduce((sum, entry) => sum + entry.uncompressedSize, 0);
  if (declared > limits.maxBytes) throw new PackEntryError(packMessages.tooManyBytes(declared, limits.maxBytes));
  if (kept.length === 0) throw new PackEntryError(packMessages.noFiles());
  return { kept, skippedEmpty };
}

const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json',
  map: 'application/json',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
  mp4: 'video/mp4',
  wasm: 'application/wasm',
  riv: 'application/octet-stream',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  xml: 'application/xml',
};

/** The Content-Type of a pack file, by its lower-cased extension; `application/octet-stream` when unknown. */
export const packContentType = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'application/octet-stream';
  return CONTENT_TYPES[name.slice(dot + 1).toLowerCase()] ?? 'application/octet-stream';
};
