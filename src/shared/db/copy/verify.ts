import type { ObjectStore } from '@/shared/storage/object-store';
import { checkBundle, readTableRows, sha256Hex, type StoreName } from './bundle';
import { MOVED_TABLES, createLanguageResolver, isHistory } from './copy-plan';
import { apiBaseLine } from './api-base';
import { tableDigest } from './digest';
import { rebasedDocuments, targetApiBase } from './load';
import { storeLines, type Stores } from './stores';
import type { CopyTables, Row } from './tables';

/**
 * `copy-verify` (spec 084 Story 3): compares a target with the bundle it was loaded from. Reads only. Per moved table
 * and per language, the bundle's and the target's row counts; per bundle file, whether the target store has it with
 * the same SHA-256; the files the export could not find. Every difference is one; `ok` only when there are none.
 */

export interface VerifyTarget {
  tables: CopyTables;
  uploads: ObjectStore;
  content: ObjectStore;
  /** The two stores as the configuration names them (printed in the report). */
  stores: Stores;
  /** The target's API base from `--api-base` (Git Issue #105, finding (a)); undefined when not given. */
  apiBase: string | undefined;
  /**
   * PUBLIC_API_BASE of the target's settings: the base on an unmarked target without `--api-base` (review of #106);
   * on any target, an `--api-base` that is not this base is refused (review nits).
   */
  settingsApiBase?: string | undefined;
  /** The target database's deployment marker. */
  deployment: string | null;
}

export interface VerifyReport {
  ok: boolean;
  differences: number;
  lines: string[];
}

/** Rows per language (rows of no language under "(none)"), resolved in plan order. */
async function countByLanguage(read: (table: string) => Promise<Row[]>): Promise<Map<string, number>> {
  const resolver = createLanguageResolver();
  const counts = new Map<string, number>();
  for (const table of MOVED_TABLES) {
    const rows = await read(table.name);
    resolver.remember(table.name, rows);
    for (const row of rows) {
      const language = resolver.languageOf(table.name, row) ?? '(none)';
      counts.set(language, (counts.get(language) ?? 0) + 1);
    }
  }
  return counts;
}

const verdict = (bundle: number, target: number): string => (bundle === target ? 'ok' : 'DIFFERS');

export async function verifyContent({ bundleDir, target }: { bundleDir: string; target: VerifyTarget }): Promise<VerifyReport> {
  const manifest = await checkBundle(bundleDir);
  // The documents as the load wrote them: resolved URLs moved to the target's API base (finding (a)).
  const toBase = targetApiBase(manifest.source, target);
  const documents = await rebasedDocuments(bundleDir, manifest.source.apiBase, toBase, target.deployment !== null);
  const expectedDigest = (table: { name: string; digest: string }): string =>
    table.name === 'app_content_versions' && documents.rebased > 0 ? tableDigest(documents.rows) : table.digest;
  const lines: string[] = [`bundle: ${bundleDir} (from ${manifest.source.deployment ?? 'an unmarked database'} at ${manifest.source.head}, ${manifest.createdAt})`,
    ...storeLines(target.stores),
    apiBaseLine(manifest.source.apiBase, toBase, documents.rebased, documents.urls > 0),
  ];
  let differences = 0;

  // The target's tables from one snapshot (Git Issue #105, finding (g)).
  const targetRows = await target.tables.snapshot(async (read) => {
    const rows = new Map<string, Row[]>();
    for (const table of MOVED_TABLES) rows.set(table.name, await read(table.name));
    return rows;
  });
  const targetRead = (table: string): Promise<Row[]> => Promise.resolve(targetRows.get(table) ?? []);

  for (const table of manifest.tables) {
    const rows = targetRows.get(table.name) ?? [];
    // Counts first; equal counts compare the rows' digests (Git Issue #105, finding (d)).
    const state = rows.length !== table.rows ? 'DIFFERS' : tableDigest(rows) !== expectedDigest(table) ? 'contents DIFFER' : 'ok';
    if (state !== 'ok') differences += 1;
    lines.push(`table ${table.name}: bundle ${String(table.rows)}, target ${String(rows.length)}, ${state}`);
  }

  const bundleLanguages = await countByLanguage((table) => readTableRows(bundleDir, table));
  const targetLanguages = await countByLanguage(targetRead);
  const languages = [...new Set([...bundleLanguages.keys(), ...targetLanguages.keys()])].sort();
  for (const language of languages) {
    const inBundle = bundleLanguages.get(language) ?? 0;
    const inTarget = targetLanguages.get(language) ?? 0;
    if (inBundle !== inTarget) differences += 1;
    lines.push(`language ${language}: bundle ${String(inBundle)}, target ${String(inTarget)}, ${verdict(inBundle, inTarget)}`);
  }

  const stores: Record<StoreName, ObjectStore> = { uploads: target.uploads, content: target.content };
  const tally = { ok: 0, missing: 0, differ: 0 };
  for (const file of manifest.files) {
    const object = await stores[file.store].get(file.key);
    if (object === undefined) {
      tally.missing += 1;
      lines.push(`file ${file.store} ${file.key}: missing`);
    } else if (sha256Hex(object.bytes) !== file.sha256) {
      tally.differ += 1;
      lines.push(`file ${file.store} ${file.key}: differs`);
    } else {
      tally.ok += 1;
    }
  }
  differences += tally.missing + tally.differ;
  lines.push(`files: ${String(tally.ok)} ok, ${String(tally.missing)} missing, ${String(tally.differ)} differ`);

  // A recording served before, whose file was gone on the source (Git Issue #39), is a warning: nothing serves it.
  for (const file of manifest.missing) {
    if (isHistory(file.table)) {
      lines.push(`warning: earlier recording missing in the bundle: ${file.store} ${file.key}`);
      continue;
    }
    lines.push(`missing in the bundle: ${file.store} ${file.key} (${file.table})`);
    differences += 1;
  }

  lines.push(differences === 0 ? 'verify: ok' : `verify: ${String(differences)} difference(s)`);
  return { ok: differences === 0, differences, lines };
}
