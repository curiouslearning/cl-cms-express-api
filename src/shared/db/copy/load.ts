import { PACK_CACHE_CONTROL } from '@/features/content-items';
import { ObjectExistsError, type ObjectStore, type StoredObject } from '@/shared/storage/object-store';
import { DB_EXIT, DbCommandError } from '../exit-codes';
import { checkBundle, readBundleFile, readTableRows, sha256Hex, type BundleFile, type StoreName } from './bundle';
import { MOVED_TABLES } from './copy-plan';
import { apiBaseLine, hasUserInfo, rebaseResolved, resolvedUrls, sameApiBase, sameApiBaseAnyScheme } from './api-base';
import { checkTargetStores, storeLines, type BucketFlags, type StoreDescription, type Stores } from './stores';
import type { CopyTables, CopyTablesWriter, Row } from './tables';

/**
 * `copy-load` (spec 084 Story 2, contracts/copy-cli.md): loads a bundle into an empty target. A dry run unless `apply`.
 * Every check runs before anything is written, in this order: the flags (2), the target's deployment marker against
 * `--deployment` (5) and the target's schema at this image's head (6, 7), both in `copy-commands.ts`; then here the
 * bundle's checksums and table list (1), the bundle's own source deployment (5), the target's stores (5, Git Issue
 * #105), the target's API base (5, then 2), the target's head equal to the bundle's (7), an empty target (8), no
 * conflicting file (8). The apply then writes the files (create-only), outside any transaction, and then the rows and
 * the counters in one transaction holding the copy lock; a failure rolls every row back (Git Issue #105 (f)).
 */

export interface LoadTarget {
  tables: CopyTables;
  uploads: ObjectStore;
  content: ObjectStore;
  /** The two stores as the configuration names them (Git Issue #105, finding (b)). */
  stores: Stores;
  /** The target's API base from `--api-base` (Git Issue #105, finding (a)); undefined when not given. */
  apiBase: string | undefined;
  /**
   * PUBLIC_API_BASE of the target's settings: the base on an unmarked target without `--api-base` (review of #106);
   * on any target, an `--api-base` that is not this base is refused (review nits).
   */
  settingsApiBase?: string | undefined;
  /** The target database's deployment marker (null when unmarked). */
  deployment: string | null;
  /** The target's schema head (a migration tag). */
  head: string;
}

export interface LoadOptions {
  bundleDir: string;
  target: LoadTarget;
  /** `--deployment`. */
  deployment?: string;
  /** `--uploads-bucket` and `--content-bucket`. */
  buckets: BucketFlags;
  /** The `--deployment` check of the db commands (`confirmDeployment`): throws exit 5. */
  confirm: (marker: string | null, given: string | undefined) => void;
  apply: boolean;
  /** Rows per insert (default 500). */
  chunkSize?: number;
}

export interface LoadReport {
  applied: boolean;
  stores: Stores;
  /** The API base line (`api base: ...`). */
  apiBase: string;
  tables: { name: string; rows: number }[];
  files: { toWrite: number; present: number; written: number };
}

const refused = (message: string): DbCommandError => new DbCommandError(message, DB_EXIT.notEmpty);

const nonEmptyTables = async (count: (table: string) => Promise<number>): Promise<string[]> => {
  const found: string[] = [];
  for (const table of MOVED_TABLES) {
    const rows = await count(table.name);
    if (rows > 0) found.push(`${table.name} (${String(rows)} row(s))`);
  }
  return found;
};

/** The Cache-Control a file of the store is written with. */
const cacheControlOf = (store: StoreName): string | undefined => (store === 'content' ? PACK_CACHE_CONTROL : undefined);

/**
 * Why a file already in a target store is not the bundle's (review of #106), or undefined when it is: other bytes,
 * another content type, or another Cache-Control. The Cache-Control is compared on every driver but `local` (which
 * does not keep it), a missing value as none: GCS reports none for an object written without one, so a public file
 * without the immutable cache time is a conflict (Git Issue #105, review nits).
 */
function conflictOf(existing: StoredObject, file: BundleFile, driver: StoreDescription['driver']): string | undefined {
  const at = `${file.store} ${file.key}`;
  if (sha256Hex(existing.bytes) !== file.sha256) return at;
  if (existing.contentType !== file.contentType) return `${at} (content type ${existing.contentType}, not ${file.contentType})`;
  const expected = cacheControlOf(file.store);
  if (driver !== 'local' && existing.cacheControl !== expected) {
    return `${at} (Cache-Control ${existing.cacheControl ?? 'none'}, not ${expected ?? 'none'})`;
  }
  return undefined;
}

const notEmptyError = (tables: string[]): DbCommandError =>
  refused(`the target already holds content in ${tables.join(', ')}; the copy loads only into an empty target; nothing was written`);

/**
 * The target's API base (Git Issue #105, review of #106). A marked target (a deployment) takes it from `--api-base`
 * only; an unmarked one (a trial) may fall back on its settings' PUBLIC_API_BASE. Refused (exit 5):
 * - an `--api-base` that is not the target's PUBLIC_API_BASE when that is set, marked target or not: the documents
 *   would point at a base the target's API does not serve, or its settings are wrong (review nits);
 * - a base equal to the source's when the bundle came from a deployment that is not the target: the target's
 *   settings are the source's, or the operator copied the wrong value.
 * Bases are compared with `sameApiBase` (scheme, host and default port normalised; review of #108); the source's base
 * is refused under either scheme. When PUBLIC_API_BASE is set, its spelling is the one returned and written, as the
 * target's API writes it, whatever spelling `--api-base` used (second review of #108). An `--api-base` with a user name
 * or password is refused first (exit 2), so credentials never reach a document or a message (third review of #108).
 */
export function targetApiBase(
  source: { deployment: string | null; apiBase: string | null },
  target: { deployment: string | null; apiBase: string | undefined; settingsApiBase?: string | undefined },
): string | undefined {
  // First, so no message below can show a user name or password (third review of #108); the command refuses it earlier.
  if (target.apiBase !== undefined && hasUserInfo(target.apiBase)) {
    throw new DbCommandError('--api-base must not carry a user name or password; nothing was written', DB_EXIT.usage);
  }
  if (target.apiBase !== undefined && target.settingsApiBase !== undefined && !sameApiBase(target.apiBase, target.settingsApiBase)) {
    throw new DbCommandError(
      `--api-base ${target.apiBase} is not the target's PUBLIC_API_BASE ${target.settingsApiBase}: give the same base in both, or correct the target's settings; nothing was written`,
      DB_EXIT.deployment,
    );
  }
  const base =
    target.apiBase === undefined ? (target.deployment === null ? target.settingsApiBase : undefined) : (target.settingsApiBase ?? target.apiBase);
  if (base !== undefined && source.deployment !== null && source.deployment !== target.deployment && source.apiBase !== null && sameApiBaseAnyScheme(base, source.apiBase)) {
    throw new DbCommandError(
      `the target's API base ${base} is the API base of the source deployment "${source.deployment}": give the target's own base with --api-base; nothing was written`,
      DB_EXIT.deployment,
    );
  }
  return base;
}

/**
 * The bundle's gameplay document versions with the source's API base in their resolved URLs replaced by the target's
 * (Git Issue #105, finding (a)): exit 2 when the bundle holds resolved URLs and the target's base is unknown.
 */
export async function rebasedDocuments(
  bundleDir: string,
  from: string | null,
  to: string | undefined,
  marked = false,
): Promise<{ rows: Row[]; rebased: number; urls: number }> {
  const versions = await readTableRows(bundleDir, 'app_content_versions');
  const urls = resolvedUrls(versions).length;
  if (urls === 0) return { rows: versions, rebased: 0, urls };
  if (from === null) {
    throw new DbCommandError(`the bundle holds ${String(urls)} resolved URL(s) but no source API base; export it again; nothing was written`, DB_EXIT.failed);
  }
  if (to === undefined) {
    throw new DbCommandError(
      marked
        ? `the bundle's gameplay documents hold ${String(urls)} URL(s) of the source's API ${from}: a marked target needs --api-base with its own API base (PUBLIC_API_BASE is not used for a deployment); nothing was written`
        : `the bundle's gameplay documents hold ${String(urls)} URL(s) of the source's API ${from}: give the target's API base with --api-base, or set PUBLIC_API_BASE as the target's API runs it; nothing was written`,
      DB_EXIT.usage,
    );
  }
  return { ...rebaseResolved(versions, from, to), urls };
}

export async function loadContent({ bundleDir, target, deployment, buckets, confirm, apply, chunkSize = 500 }: LoadOptions): Promise<LoadReport> {
  const manifest = await checkBundle(bundleDir);
  const planned = MOVED_TABLES.map((table) => table.name).join(',');
  if (manifest.tables.map((table) => table.name).join(',') !== planned) {
    throw new DbCommandError('the bundle does not list the tables this image moves (made by another version?); nothing was written', DB_EXIT.failed);
  }
  confirm(target.deployment, deployment);
  if (manifest.source.deployment !== null && target.deployment === manifest.source.deployment) {
    throw new DbCommandError(
      `the bundle came from the deployment "${manifest.source.deployment}", which is the target: a bundle is never loaded back into its source; nothing was written`,
      DB_EXIT.deployment,
    );
  }
  checkTargetStores({ stores: target.stores, marker: target.deployment, buckets, source: manifest.source.stores });
  const toBase = targetApiBase(manifest.source, target);
  const documents = await rebasedDocuments(bundleDir, manifest.source.apiBase, toBase, target.deployment !== null);
  if (target.head !== manifest.source.head) {
    throw new DbCommandError(
      `the bundle was exported at schema head ${manifest.source.head} but the target is at ${target.head}; migrate the target with the same image first; nothing was written`,
      DB_EXIT.notAtHead,
    );
  }
  const busy = await nonEmptyTables((table) => target.tables.count(table));
  if (busy.length > 0) throw notEmptyError(busy);

  const stores: Record<StoreName, ObjectStore> = { uploads: target.uploads, content: target.content };
  const toWrite: BundleFile[] = [];
  const conflicts: string[] = [];
  let present = 0;
  for (const file of manifest.files) {
    const existing = await stores[file.store].get(file.key);
    if (existing === undefined) {
      toWrite.push(file);
      continue;
    }
    const conflict = conflictOf(existing, file, target.stores[file.store].driver);
    if (conflict === undefined) present += 1;
    else conflicts.push(conflict);
  }
  if (conflicts.length > 0) {
    throw refused(`the target stores already hold different files at ${conflicts.join(', ')}; nothing was written`);
  }

  const tables = manifest.tables.map(({ name, rows }) => ({ name, rows }));
  const apiBase = apiBaseLine(manifest.source.apiBase, toBase, documents.rebased, documents.urls > 0);
  if (!apply) return { applied: false, stores: target.stores, apiBase, tables, files: { toWrite: toWrite.length, present, written: 0 } };

  // 1. The files, before and outside the row transaction (Git Issue #105, finding (f)): a slow upload holds no
  // transaction or lock. Create-only, so running the load again is safe: a file already there with the same bytes is
  // skipped. A failure here leaves every table empty.
  const written: string[] = [];
  const writtenLines = (): string => written.map((file) => `written: ${file}`).join('\n');
  const stay = (): string => `${String(written.length)} file(s) were written and stay (a new load skips them)`;
  for (const file of toWrite) {
    const bytes = await readBundleFile(bundleDir, file.store, file.key);
    const cacheControl = cacheControlOf(file.store);
    const options = cacheControl === undefined ? { ifAbsent: true } : { ifAbsent: true, cacheControl };
    try {
      await stores[file.store].putBytes(file.key, bytes, file.contentType, options);
      written.push(`${file.store} ${file.key}`);
    } catch (error: unknown) {
      if (!(error instanceof ObjectExistsError)) {
        throw new DbCommandError(
          `writing the ${file.store} file ${file.key} failed: ${error instanceof Error ? error.message : String(error)}; no row was written; ${stay()}`,
          DB_EXIT.failed,
          writtenLines(),
        );
      }
      // Another writer put the key since the checks: the same file is as good as ours, any other stops the load.
      const existing = await stores[file.store].get(file.key);
      const conflict = existing === undefined ? `${file.store} ${file.key}` : conflictOf(existing, file, target.stores[file.store].driver);
      if (conflict !== undefined) {
        throw refused(`the target store got a different file while the load ran: ${conflict}; no row was written; ${stay()}`);
      }
      present += 1;
    }
  }

  // 2. The rows, in one transaction holding the copy lock.
  const work = async (tx: CopyTablesWriter): Promise<void> => {
    // Checked again under the lock: another load may have finished since the dry-run checks.
    const busyNow = await nonEmptyTables(tx.count);
    if (busyNow.length > 0) throw notEmptyError(busyNow);
    for (const table of MOVED_TABLES) {
      // Gameplay document versions with their resolved URLs moved to the target's API base (finding (a)).
      const rows = table.name === 'app_content_versions' ? documents.rows : await readTableRows(bundleDir, table.name);
      for (let start = 0; start < rows.length; start += chunkSize) await tx.insert(table.name, rows.slice(start, start + chunkSize));
      await tx.resetCounters(table.name);
    }
  };
  let result: Awaited<ReturnType<CopyTables['transaction']>>;
  try {
    result = await target.tables.transaction(work);
  } catch (error: unknown) {
    if (error instanceof DbCommandError) throw error;
    // Usually the transaction rolled back. If the connection was lost while committing, its outcome is unknown: the
    // dry run tells, because it refuses a target that holds rows (Git Issue #105, finding (h)).
    throw new DbCommandError(
      `the row transaction failed and its table writes were rolled back: ${error instanceof Error ? error.message : String(error)}; ${stay()}. If the connection was lost while committing, the outcome is unknown: run the dry run again: exit 8 naming the tables (the target already holds content in ...) means the rows were committed, so run copy-verify; exit 0 means no row was written, so run --apply again; if --apply then says another copy-load is running, wait and run the dry run again`,
      DB_EXIT.failed,
      writtenLines(),
    );
  }
  if (!result.locked) {
    throw new DbCommandError(`another copy-load is running on this database; no row was written; ${stay()}`, DB_EXIT.failed, writtenLines());
  }
  return { applied: true, stores: target.stores, apiBase, tables, files: { toWrite: toWrite.length, present, written: written.length } };
}

/** The load's report lines (stdout). */
export function formatLoadReport(report: LoadReport): string {
  const verb = report.applied ? 'written' : 'to write';
  const rows = report.tables.reduce((sum, table) => sum + table.rows, 0);
  return [
    ...storeLines(report.stores),
    report.apiBase,
    ...report.tables.map((table) => `table ${table.name}: ${String(table.rows)} row(s) ${verb}`),
    `files: ${String(report.applied ? report.files.written : report.files.toWrite)} ${verb}, ${String(report.files.present)} already present`,
    report.applied
      ? `applied: ${String(rows)} row(s) and ${String(report.files.written)} file(s) written`
      : `dry run: nothing was written (${String(rows)} row(s) and ${String(report.files.toWrite)} file(s) would be written; run again with --apply)`,
  ].join('\n');
}
