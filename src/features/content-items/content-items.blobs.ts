import { crc32, deflateSync } from 'node:zlib';
import { strToU8, zipSync, type Zippable } from 'fflate';
import type { ObjectSeed } from '@/shared/storage/object-store';
import { contentItemsFixtures } from './content-items.fixtures';
import type { ContentItemRecord } from './content-items.repository';

/** Fixed timestamp so seed ZIPs are byte-for-byte deterministic. */
const MTIME = new Date('2026-01-01T00:00:00.000Z');

/**
 * A tiny but real HTML5 "game": root-relative asset paths (exercising the preview rewrite) and a
 * script that reads the tile from the query string and shows which tiers it was built from.
 */
const engineFiles = (row: ContentItemRecord): Zippable => ({
  'index.html': strToU8(
    [
      '<!doctype html>',
      '<html><head><meta charset="utf-8">',
      `<title>${row.engineSlug} v${String(row.version)}</title>`,
      '<link rel="stylesheet" href="/style.css">',
      '</head><body><main id="app">',
      `<h1>${row.engineSlug} engine v${String(row.version)}</h1>`,
      '<p id="tile">Loading…</p><pre id="tiers"></pre>',
      '</main><script src="/game.js"></script></body></html>',
    ].join('\n'),
  ),
  'style.css': strToU8('body{font-family:sans-serif;margin:2rem;background:#fffbe6}h1{color:#7a4b00}'),
  'game.js': strToU8(
    [
      'const q = new URLSearchParams(location.search);',
      "const lang = q.get('cr_lang') || q.get('lang') || '';",
      "const book = q.get('cr_book') || q.get('book') || '';",
      "document.getElementById('tile').textContent = 'book: ' + (book || '(none)') + ', language: ' + lang;",
      'const files = [];',
      "if (book) files.push('content/' + book + '/book.json');",
      "files.push('content/' + (book || '_') + '/' + lang + '/strings.json');",
      'Promise.all(files.map((f) => fetch(f).then((r) => (r.ok ? r.json() : { missing: f }))))',
      "  .then((parts) => { document.getElementById('tiers').textContent = JSON.stringify(parts, null, 2); });",
    ].join('\n'),
  ),
});

const coreFiles = (row: ContentItemRecord): Zippable => ({
  [`content/${row.bookSlug}/book.json`]: strToU8(JSON.stringify({ book: row.bookSlug, version: row.version })),
});

const langFiles = (row: ContentItemRecord): Zippable => ({
  [`content/${row.bookSlug || '_'}/${row.langCode}/strings.json`]: strToU8(
    JSON.stringify({ language: row.langCode, version: row.version, greeting: `Hello from ${row.langCode} v${String(row.version)}` }),
  ),
});

export function fixtureZip(row: ContentItemRecord): Uint8Array {
  const files = row.kind === 'engine' ? engineFiles(row) : row.kind === 'core' ? coreFiles(row) : langFiles(row);
  return zipSync(files, { mtime: MTIME, level: 6 });
}

const pngChunk = (type: string, data: Buffer): Buffer => {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
};

/** A solid-colour square PNG (RGB, 8-bit), coloured deterministically from `seed`. */
export function solidPng(seed: string, size = 32): Uint8Array {
  let hue = 7;
  for (let i = 0; i < seed.length; i += 1) hue = (hue * 31 + seed.charCodeAt(i)) % 360;
  const [r, g, b] = [hue, (hue + 120) % 360, (hue + 240) % 360].map((v) => 64 + Math.round((v / 360) * 160));
  const row = Buffer.alloc(1 + size * 3);
  for (let x = 0; x < size; x += 1) row.set([r ?? 0, g ?? 0, b ?? 0], 1 + x * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      pngChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

/** Blobs for the seeded content items: a ZIP for each, a PNG icon for each language pack. */
export function contentItemBlobs(rows: ContentItemRecord[] = contentItemsFixtures()): ObjectSeed {
  const seed: ObjectSeed = {};
  for (const row of rows) {
    seed[row.storageKey] = { bytes: fixtureZip(row), contentType: 'application/zip' };
    if (row.iconStorageKey) seed[row.iconStorageKey] = { bytes: solidPng(row.langCode), contentType: 'image/png' };
  }
  return seed;
}
