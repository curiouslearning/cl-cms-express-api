import { readdir } from 'node:fs/promises';
import type { ObjectStore } from '@/shared/storage/object-store';
import { DB_EXIT, DbCommandError } from '../exit-codes';
import { BUNDLE_VERSION, writeBundleFile, writeManifest, writeTableFile, type BundleManifest, type MissingFile, type StoreName } from './bundle';
import { resolvedUrls, typedLinksUnderBase, urlsOutsideBase } from './api-base';
import { MOVED_TABLES, createLanguageResolver, iconKey, isHistory, packPrefix } from './copy-plan';
import { storeLines, type Stores } from './stores';
import type { CopyTables, Row, SnapshotSql } from './tables';

/**
 * `copy-export` (spec 084 Story 1): reads the moved tables and the files they point to, and writes a bundle. Reads only:
 * the source is never written. The manifest is written last, so a folder without one is an export that did not finish.
 */

export interface ExportOptions {
  tables: CopyTables;
  /** The private uploads store (pictures, recordings, ZIPs, icons). */
  uploads: ObjectStore;
  /** The public content store (extracted packs and icons). */
  content: ObjectStore;
  /** The two stores as the configuration names them (recorded in the bundle, printed in the report). */
  stores: Stores;
  /** The source's API base (`--api-base` or PUBLIC_API_BASE), recorded in the bundle; undefined when unknown. */
  apiBase: string | undefined;
  /** The bundle folder: must not exist, or be empty. */
  outDir: string;
  /** Languages left behind with every row and file that belongs to them (QA languages). */
  excludeLanguages: readonly string[];
  /** List missing files in the bundle instead of failing. */
  allowMissing: boolean;
  /**
   * The source's deployment marker and schema head, or how to read them inside the read snapshot (review of #106), so
   * they describe the same moment as the rows.
   */
  source: SourceFacts | ((sql: SnapshotSql) => Promise<SourceFacts>);
  now: () => Date;
}

export interface SourceFacts {
  deployment: string | null;
  head: string;
}

export interface ExportReport {
  outDir: string;
  stores: Stores;
  apiBase: string | null;
  resolvedUrls: number;
  /** Links an editor typed under the source's API base, as `<version> <path>: <url>` (copied unchanged; a warning). */
  typedLinks: string[];
  tables: { name: string; rows: number }[];
  files: Record<StoreName, { count: number; bytes: number }>;
  /** Files rows point to that the stores do not have; those of `isHistory` tables are warnings. */
  missing: MissingFile[];
  excludedLanguages: string[];
  /** Records of what was served whose language no longer exists, left behind (Git Issue #39). */
  skipped: { table: string; language: string; rows: number }[];
}

interface FileRef {
  store: StoreName;
  key: string;
  table: string;
}

const byJson = (a: Row, b: Row): number => {
  const left = JSON.stringify(a);
  const right = JSON.stringify(b);
  return left < right ? -1 : left > right ? 1 : 0;
};

const isNonEmptyFolder = async (dir: string): Promise<boolean> => {
  try {
    return (await readdir(dir)).length > 0;
  } catch {
    return false;
  }
};

/** The files a moved row points to: its uploads-store columns, and a content item's public pack and icon. */
async function fileRefsOf(table: string, row: Row, files: readonly string[], content: ObjectStore): Promise<{ refs: FileRef[]; missing: FileRef[] }> {
  const refs: FileRef[] = [];
  const missing: FileRef[] = [];
  for (const column of files) {
    const key = row[column];
    if (typeof key === 'string' && key !== '') refs.push({ store: 'uploads', key, table });
  }
  const id = row['id'];
  if (table === 'content_items' && typeof id === 'string') {
    const pack = await content.list(packPrefix(id));
    for (const key of pack) refs.push({ store: 'content', key, table });
    // A row whose pack values are set says the pack was extracted: its manifest must be there.
    const manifestKey = `${packPrefix(id)}manifest.json`;
    if (row['pack_bytes'] !== null && row['pack_bytes'] !== undefined && !pack.includes(manifestKey)) {
      missing.push({ store: 'content', key: manifestKey, table });
    }
    if (await content.exists(iconKey(id))) refs.push({ store: 'content', key: iconKey(id), table });
  }
  return { refs, missing };
}

export async function exportContent(options: ExportOptions): Promise<ExportReport> {
  const { tables, uploads, content, stores: described, apiBase, outDir, allowMissing, source, now } = options;
  const excluded = [...new Set(options.excludeLanguages)].sort();
  if (await isNonEmptyFolder(outDir)) {
    throw new DbCommandError(`the output folder ${outDir} is not empty; give a new folder`, DB_EXIT.usage);
  }
  // Every moved table from one snapshot (Git Issue #105, finding (g)); the files are read after it closes.
  const { facts, rows: snapshot } = await tables.snapshot(async (read, sql) => {
    const facts = typeof source === 'function' ? await source(sql) : source;
    const rows = new Map<string, Row[]>();
    for (const table of MOVED_TABLES) rows.set(table.name, await read(table.name));
    return { facts, rows };
  });
  const codes = new Set((snapshot.get('languages') ?? []).map((row) => row['code']));
  const unknown = excluded.filter((code) => !codes.has(code));
  if (unknown.length > 0) {
    throw new DbCommandError(`--exclude-language names no language of the source: ${unknown.join(', ')}; nothing was exported`, DB_EXIT.usage);
  }

  const resolver = createLanguageResolver();
  const keptRows = new Map<string, Row[]>();
  const skipped: ExportReport['skipped'] = [];
  for (const table of MOVED_TABLES) {
    const all = snapshot.get(table.name) ?? [];
    resolver.remember(table.name, all);
    const orphans = new Map<string, number>();
    const kept = all.filter((row) => {
      const language = resolver.languageOf(table.name, row);
      if (table.history && language !== null && !codes.has(language)) {
        orphans.set(language, (orphans.get(language) ?? 0) + 1);
        return false;
      }
      return language === null || !excluded.includes(language);
    });
    for (const [language, rows] of [...orphans].sort(([a], [b]) => (a < b ? -1 : 1))) skipped.push({ table: table.name, language, rows });
    keptRows.set(table.name, kept.sort(byJson));
  }

  // Every URL the API made in a resolved document must start with `<source base>/api/`, which the bundle records (Git
  // Issue #105, finding (a) and the review of #106).
  const urls = resolvedUrls(keptRows.get('app_content_versions') ?? []);
  if (urls.length > 0 && apiBase === undefined) {
    throw new DbCommandError(
      `the source's gameplay documents hold ${String(urls.length)} resolved URL(s) but its API base is unknown: set PUBLIC_API_BASE as the source's API runs it, or give --api-base; nothing was exported`,
      DB_EXIT.usage,
    );
  }
  const outside = apiBase === undefined ? [] : urlsOutsideBase(urls, apiBase);
  if (outside.length > 0) {
    throw new DbCommandError(
      `${String(outside.length)} resolved URL(s) do not start with the source's API base ${String(apiBase)} (the API resolved them with another base); find out why before copying; no manifest was written`,
      DB_EXIT.failed,
      outside.map((line) => `outside the API base: ${line}`).join('\n'),
    );
  }

  // Links an editor typed under the source's base stay as they are: listed as warnings (Git Issue #105, review nits).
  const typedLinks = apiBase === undefined ? [] : typedLinksUnderBase(keptRows.get('app_content_versions') ?? [], apiBase);

  const manifestTables: BundleManifest['tables'] = [];
  const refs = new Map<string, FileRef>();
  const missing: FileRef[] = [];
  for (const table of MOVED_TABLES) {
    const kept = keptRows.get(table.name) ?? [];
    manifestTables.push({ name: table.name, ...(await writeTableFile(outDir, table.name, kept)) });
    for (const row of kept) {
      const found = await fileRefsOf(table.name, row, table.files, content);
      // The first table that names a key keeps it: a served recording is its asset's, not only a version's.
      for (const ref of found.refs) if (!refs.has(`${ref.store}\0${ref.key}`)) refs.set(`${ref.store}\0${ref.key}`, ref);
      missing.push(...found.missing);
    }
  }

  const stores: Record<StoreName, ObjectStore> = { uploads, content };
  const files: BundleManifest['files'] = [];
  const ordered = [...refs.values()].sort((a, b) => (a.store === b.store ? (a.key < b.key ? -1 : 1) : a.store < b.store ? -1 : 1));
  for (const ref of ordered) {
    const object = await stores[ref.store].get(ref.key);
    if (object === undefined) {
      missing.push(ref);
      continue;
    }
    const written = await writeBundleFile(outDir, ref.store, ref.key, object.bytes);
    files.push({ store: ref.store, key: ref.key, bytes: written.bytes, contentType: object.contentType, sha256: written.sha256 });
  }

  const served = missing.filter((ref) => !isHistory(ref.table));
  if (served.length > 0 && !allowMissing) {
    throw new DbCommandError(
      `${String(served.length)} file(s) that moved rows point to are not in the stores; no manifest was written (give --allow-missing to list them in the bundle instead)`,
      DB_EXIT.failed,
      served.map((ref) => `missing: ${ref.store} ${ref.key} (${ref.table})`).join('\n'),
    );
  }

  await writeManifest(outDir, {
    format: 'cl-cms-content-bundle',
    version: BUNDLE_VERSION,
    createdAt: now().toISOString(),
    source: { ...facts, stores: described, apiBase: apiBase ?? null },
    excludedLanguages: excluded,
    tables: manifestTables,
    files,
    missing: missing.map(({ store, key, table }) => ({ store, key, table })),
  });

  const totals = (store: StoreName): { count: number; bytes: number } => {
    const ofStore = files.filter((file) => file.store === store);
    return { count: ofStore.length, bytes: ofStore.reduce((sum, file) => sum + file.bytes, 0) };
  };
  return {
    outDir,
    stores: described,
    apiBase: apiBase ?? null,
    resolvedUrls: urls.length,
    typedLinks: typedLinks.map(({ versionId, path, url }) => `${versionId} ${path}: ${url}`),
    tables: manifestTables.map(({ name, rows }) => ({ name, rows })),
    files: { uploads: totals('uploads'), content: totals('content') },
    missing: missing.map(({ store, key, table }) => ({ store, key, table })),
    excludedLanguages: excluded,
    skipped,
  };
}

/** The export's report lines (stdout). */
export function formatExportReport(report: ExportReport): string {
  const rows = report.tables.reduce((sum, table) => sum + table.rows, 0);
  const earlier = report.missing.filter((file) => isHistory(file.table));
  const missing = report.missing.filter((file) => !isHistory(file.table));
  return [
    `bundle: ${report.outDir}`,
    ...storeLines(report.stores),
    report.resolvedUrls > 0 ? `api base: ${String(report.apiBase)} (${String(report.resolvedUrls)} resolved URL(s))` : `api base: ${report.apiBase ?? 'none'} (no resolved URL)`,
    `excluded languages: ${report.excludedLanguages.length > 0 ? report.excludedLanguages.join(', ') : 'none'}`,
    ...report.tables.map((table) => `table ${table.name}: ${String(table.rows)} row(s)`),
    ...report.skipped.map(({ table, language, rows }) => `skipped: ${table}: ${String(rows)} row(s) of the language ${language}, which no longer exists`),
    `files: uploads ${String(report.files.uploads.count)} (${String(report.files.uploads.bytes)} bytes), content ${String(report.files.content.count)} (${String(report.files.content.bytes)} bytes)`,
    ...missing.map((file) => `missing: ${file.store} ${file.key} (${file.table})`),
    ...earlier.map((file) => `warning: earlier recording missing: ${file.store} ${file.key}`),
    ...report.typedLinks.map((link) => `warning: typed link under the source's API base, copied unchanged: ${link}`),
    `export: ${String(rows)} row(s) in ${String(report.tables.length)} tables, ${String(report.files.uploads.count + report.files.content.count)} file(s), ${String(earlier.length)} earlier recording(s) missing, ${String(missing.length)} missing, ${String(report.typedLinks.length)} typed link warning(s)`,
  ].join('\n');
}
