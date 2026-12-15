import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { assertContentKey } from '@/features/v2-format';
import { assertObjectKey } from '@/shared/storage/object-store';
import { DB_EXIT, DbCommandError } from '../exit-codes';
import { tableDigest } from './digest';
import { storesSchema } from './stores';
import type { Row } from './tables';

/**
 * The content bundle (spec 084, data-model.md): a folder holding `bundle.json` (the manifest), `tables/<table>.json`
 * (each a JSON array of rows) and `files/<store>/<key>` (media files under their store keys). Every table file and
 * media file carries its SHA-256 in the manifest, and `checkBundle` refuses a bundle that does not match it.
 */

export const BUNDLE_FORMAT = 'cl-cms-content-bundle';
/**
 * Version 2 (Git Issue #105) adds each table's row digest, the source's stores and its API base; version 1 bundles are
 * refused.
 */
export const BUNDLE_VERSION = 2;
export const MANIFEST_FILE = 'bundle.json';

export const STORE_NAMES = ['uploads', 'content'] as const;
export type StoreName = (typeof STORE_NAMES)[number];

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'a SHA-256 in hex');

export const manifestSchema = z.object({
  format: z.literal(BUNDLE_FORMAT),
  version: z.literal(BUNDLE_VERSION),
  createdAt: z.iso.datetime(),
  source: z.object({ deployment: z.string().nullable(), head: z.string().min(1), stores: storesSchema, apiBase: z.string().nullable() }),
  excludedLanguages: z.array(z.string()),
  tables: z.array(z.object({ name: z.string().regex(/^[a-z_]+$/), rows: z.number().int().nonnegative(), sha256, digest: sha256 })),
  files: z.array(
    z.object({ store: z.enum(STORE_NAMES), key: z.string().min(1), bytes: z.number().int().nonnegative(), contentType: z.string(), sha256 }),
  ),
  missing: z.array(z.object({ store: z.enum(STORE_NAMES), key: z.string().min(1), table: z.string() })),
});

export type BundleManifest = z.infer<typeof manifestSchema>;
export type BundleFile = BundleManifest['files'][number];
export type MissingFile = BundleManifest['missing'][number];

export const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Each store's own key rule: a key the store would refuse is never used as a path. */
const KEY_RULES: Record<StoreName, (key: string) => void> = { uploads: assertObjectKey, content: assertContentKey };

const inside = (root: string, file: string): string => {
  const resolved = path.resolve(root, file);
  if (!resolved.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error(`"${file}" is outside the bundle folder`);
  return resolved;
};

/** Where a store's file lives in the bundle; throws on a key the store would refuse. */
export function bundleFilePath(dir: string, store: StoreName, key: string): string {
  KEY_RULES[store](key);
  return inside(dir, path.join('files', store, key));
}

/** Where a table's rows live in the bundle. */
export function tableFilePath(dir: string, table: string): string {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`"${table}" is not a table name`);
  return inside(dir, path.join('tables', `${table}.json`));
}

const writeCreating = async (file: string, bytes: Uint8Array | string): Promise<void> => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: 'wx' });
};

/** Writes a table's rows; returns the count, the file's SHA-256 and the rows' digest. */
export async function writeTableFile(dir: string, table: string, rows: readonly Row[]): Promise<{ rows: number; sha256: string; digest: string }> {
  const bytes = Buffer.from(JSON.stringify(rows), 'utf8');
  await writeCreating(tableFilePath(dir, table), bytes);
  return { rows: rows.length, sha256: sha256Hex(bytes), digest: tableDigest(rows) };
}

export async function readTableRows(dir: string, table: string): Promise<Row[]> {
  return z.array(z.record(z.string(), z.unknown())).parse(JSON.parse(await readFile(tableFilePath(dir, table), 'utf8')));
}

/** Writes one media file; returns its size and SHA-256. */
export async function writeBundleFile(dir: string, store: StoreName, key: string, bytes: Uint8Array): Promise<{ bytes: number; sha256: string }> {
  await writeCreating(bundleFilePath(dir, store, key), bytes);
  return { bytes: bytes.byteLength, sha256: sha256Hex(bytes) };
}

export async function readBundleFile(dir: string, store: StoreName, key: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(bundleFilePath(dir, store, key)));
}

/** Written last by the export: a folder without it is not a bundle. */
export async function writeManifest(dir: string, manifest: BundleManifest): Promise<void> {
  await writeCreating(path.join(dir, MANIFEST_FILE), `${JSON.stringify(manifestSchema.parse(manifest), null, 2)}\n`);
}

const failed = (message: string): DbCommandError => new DbCommandError(message, DB_EXIT.failed);

/** Reads and validates `bundle.json`; exit 1 when it is missing or not a bundle manifest. */
export async function readManifest(dir: string): Promise<BundleManifest> {
  let text: string;
  try {
    text = await readFile(path.join(dir, MANIFEST_FILE), 'utf8');
  } catch {
    throw failed(`${dir} has no ${MANIFEST_FILE}: not a content bundle (an export that did not finish writes none)`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw failed(`${MANIFEST_FILE} in ${dir} is not JSON`);
  }
  const version = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>)['version'] : undefined;
  if (typeof version === 'number' && version !== BUNDLE_VERSION) {
    throw failed(
      `${MANIFEST_FILE} in ${dir} is a version ${String(version)} bundle; this image reads version ${String(BUNDLE_VERSION)} only (export again with this image); nothing was written`,
    );
  }
  const result = manifestSchema.safeParse(parsed);
  if (!result.success) {
    throw failed(`${MANIFEST_FILE} in ${dir} is not a ${BUNDLE_FORMAT} version ${String(BUNDLE_VERSION)} manifest: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
  }
  return result.data;
}

const readOrUndefined = async (file: string): Promise<Uint8Array | undefined> => {
  try {
    return new Uint8Array(await readFile(file));
  } catch {
    return undefined;
  }
};

/**
 * Reads the manifest and checks every table file and media file against it (exit 1 naming every difference). Returns
 * the manifest. Keys are checked with their store's rule first, so a manifest cannot point outside the folder.
 */
export async function checkBundle(dir: string): Promise<BundleManifest> {
  const manifest = await readManifest(dir);
  const problems: string[] = [];
  for (const table of manifest.tables) {
    const bytes = await readOrUndefined(tableFilePath(dir, table.name));
    if (bytes === undefined || sha256Hex(bytes) !== table.sha256) problems.push(`table ${table.name}`);
    else if (tableDigest(await readTableRows(dir, table.name)) !== table.digest) problems.push(`table ${table.name} (row digest)`);
  }
  for (const file of manifest.files) {
    let where: string;
    try {
      where = bundleFilePath(dir, file.store, file.key);
    } catch {
      problems.push(`${file.store} file ${file.key} (not a valid key)`);
      continue;
    }
    const bytes = await readOrUndefined(where);
    if (bytes === undefined || bytes.byteLength !== file.bytes || sha256Hex(bytes) !== file.sha256) problems.push(`${file.store} file ${file.key}`);
  }
  if (problems.length > 0) {
    throw failed(`the bundle does not match its ${MANIFEST_FILE} (missing or changed): ${problems.join(', ')}; nothing was written`);
  }
  return manifest;
}
