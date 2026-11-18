import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync, type Zippable } from 'fflate';

/** Fixed timestamp so fixture ZIPs are byte-for-byte deterministic. */
const MTIME = new Date('2026-01-01T00:00:00.000Z');

export interface ZipFixtureEntry {
  /** The name as it must appear in the ZIP. */
  name: string;
  data?: Uint8Array | string;
  /** A Unix symbolic link entry (made on Unix, mode 0o120777); its data is the link target. */
  symlink?: boolean;
  /**
   * Written under this name first, then its bytes are patched to `name` (same UTF-8 length) in the local and the
   * central headers. For names the ZIP writer would not accept as an object key (`\`, `..`, a leading `/`, a duplicate).
   */
  placeholder?: string;
}

export interface ZipFixtureOptions {
  /** 0 stores the data uncompressed, so tests can corrupt it in place. Default 6. */
  level?: 0 | 6;
}

const toBytes = (data: Uint8Array | string | undefined): Uint8Array =>
  typeof data === 'string' ? strToU8(data) : (data ?? new Uint8Array(0));

const replaceAll = (zip: Uint8Array, from: Uint8Array, to: Uint8Array): void => {
  if (from.length !== to.length) throw new Error('A ZIP fixture placeholder must have the same length as its name');
  const buffer = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  let at = buffer.indexOf(from);
  while (at !== -1) {
    buffer.set(to, at);
    at = buffer.indexOf(from, at + from.length);
  }
};

/** Builds a real ZIP in memory from fixture entries. */
export function buildZip(entries: readonly ZipFixtureEntry[], { level = 6 }: ZipFixtureOptions = {}): Uint8Array {
  const files: Zippable = {};
  for (const entry of entries) {
    const key = entry.placeholder ?? entry.name;
    const data = toBytes(entry.data);
    files[key] = entry.symlink ? [data, { os: 3, attrs: 0o120777 * 0x10000, level: 0 }] : [data, { level }];
  }
  const zip = zipSync(files, { mtime: MTIME });
  for (const entry of entries) {
    if (entry.placeholder !== undefined) replaceAll(zip, strToU8(entry.placeholder), strToU8(entry.name));
  }
  return zip;
}

/** Sets the "encrypted" flag (general purpose bit 0) on every local and central header of a ZIP. */
export function markEncrypted(zip: Uint8Array): Uint8Array {
  const buffer = Buffer.from(zip);
  for (const [signature, flagOffset] of [
    [0x04034b50, 6],
    [0x02014b50, 8],
  ] as const) {
    for (let at = 0; at + 4 <= buffer.length; at += 1) {
      if (buffer.readUInt32LE(at) === signature) buffer.writeUInt16LE(buffer.readUInt16LE(at + flagOffset) | 1, at + flagOffset);
    }
  }
  return new Uint8Array(buffer);
}

/** Replaces the first occurrence of `from` with `to` (same length) in a ZIP's bytes, e.g. stored data. */
export function patchBytes(zip: Uint8Array, from: string, to: string): Uint8Array {
  const buffer = Buffer.from(zip);
  const at = buffer.indexOf(strToU8(from));
  if (at === -1 || from.length !== to.length) throw new Error(`Cannot patch "${from}" in the ZIP fixture`);
  buffer.set(strToU8(to), at);
  return new Uint8Array(buffer);
}

/** A temp folder for ZIP files written to disk; `cleanup()` removes it. */
export function createZipScratch(): { dir: string; write: (name: string, bytes: Uint8Array) => string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'cl-zip-'));
  return {
    dir,
    write: (name, bytes) => {
      const file = path.join(dir, name);
      writeFileSync(file, bytes);
      return file;
    },
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
