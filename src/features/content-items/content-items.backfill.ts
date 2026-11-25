// The pack backfill (spec 034, CLT-205): gives content items uploaded before spec 028 the public pack, icon and row
// values a new upload gets, with spec 028's own extractPack and storePackIcon. Independent of the CLI and HTTP; the
// `db backfill-packs` command wires it. Idempotent: each step is skipped when already done (data-model.md).
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createV2Validator, iconPath, packFilePath, packManifestPath, type PackManifest } from '@/features/v2-format';
import type { Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import { openZip, type ZipReader } from '@/shared/zip/zip-reader';
import { classifyEntries, type PackLimits } from './content-items.pack-entries';
import { deleteKeys, extractPack, PackConflictError, storePackIcon, type ExtractedPack } from './content-items.packs';
import type { ContentItemPatch, ContentItemRecord, ContentItemsRepository } from './content-items.repository';

export type BackfillOutcome = 'done' | 'skipped' | 'failed' | 'missing';
/** `clean`: a half-written pack was removed before the second extraction. */
export type BackfillStep = 'clean' | 'extract' | 'icon' | 'row';

export interface BackfillItemReport {
  id: string;
  /** `engine ftm v1`, `core crwp/the-cat v1`, `lang ftm/es v1`, `lang crwp/the-cat/en v1`. */
  label: string;
  outcome: BackfillOutcome;
  /** The steps taken (or, in a dry run, planned). */
  steps: BackfillStep[];
  /** Why the item failed or is missing. */
  reason?: string;
  /** A language item without a stored icon: the app list hides it until it gets one (CLT-206, CLT-238). */
  noIcon: boolean;
}

export interface BackfillReport {
  dryRun: boolean;
  items: BackfillItemReport[];
}

export interface BackfillPacksDeps {
  repository: Pick<ContentItemsRepository, 'findAll' | 'update'>;
  /** The private uploads store: read only. */
  uploads: Pick<ObjectStore, 'get' | 'exists'>;
  /** The public content store (spec 027). */
  content: Pick<ObjectStore, 'putStream' | 'putBytes' | 'delete' | 'exists' | 'get'>;
  limits: PackLimits;
  /** Report only: no store write or delete, no row update. */
  dryRun: boolean;
  /** Where the stored ZIP and icon are written for extraction (default: the OS temporary folder). */
  tempDir?: string;
  logger?: Pick<Logger, 'warn' | 'debug'>;
  /** Spec 028's extraction (tests wrap it). */
  extract?: typeof extractPack;
  /** Opens a ZIP to list the keys of a half-written pack (the yauzl adapter by default). */
  openZip?: (path: string) => Promise<ZipReader>;
}

const silent: Pick<Logger, 'warn' | 'debug'> = { warn: () => undefined, debug: () => undefined };

/** A stored file the step needs is not in the uploads store. */
class MissingStoredFile extends Error {
  constructor(what: 'ZIP' | 'icon', key: string) {
    super(`the stored ${what} "${key}" is not in the uploads store`);
    this.name = 'MissingStoredFile';
  }
}

const STORED_MANIFEST_INVALID = "the stored manifest.json is missing, not valid, or not this item's (id and version); it was left as it is";
const ICON_APPEARED = 'the public icon appeared while the backfill ran; run it again';
const ITEM_DELETED = 'the item was deleted while the backfill ran; its public files stay, unreferenced';
const PATCH_FIELDS = ['packBytes', 'packFileCount', 'iconBytes', 'iconSha256'] as const;
const STILL_CONFLICTS =
  "the content store still holds files of this pack after cleaning it (another run at the same time?); run the backfill again";

export const backfillLabel = (item: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode' | 'version'>): string => {
  const tile = [item.engineSlug, item.bookSlug, item.langCode].filter((part) => part !== '').join('/');
  return `${item.kind} ${tile} v${String(item.version)}`;
};

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** Every content key a pack of this ZIP can have (spec 028's classification, spec 026's path helper). */
async function packKeys(zipPath: string, itemId: string, limits: PackLimits, open: (path: string) => Promise<ZipReader>): Promise<string[]> {
  const reader = await open(zipPath);
  try {
    return classifyEntries(await reader.entries(), itemId, limits).kept.map((entry) => packFilePath(itemId, entry.name));
  } finally {
    reader.close();
  }
}

/**
 * Backfills every content item (FR-001 to FR-008, FR-010): pack, public icon and row values, each only when missing.
 * One item's failure or missing stored file is reported and the run goes on. Never writes to the uploads store.
 */
export async function backfillPacks(deps: BackfillPacksDeps): Promise<BackfillReport> {
  const { repository, uploads, content, limits, dryRun, logger = silent, extract = extractPack, openZip: open = openZip } = deps;
  const validator = createV2Validator();
  const items: BackfillItemReport[] = [];

  const fetchToFile = async (folder: string, what: 'ZIP' | 'icon', key: string): Promise<string> => {
    const stored = await uploads.get(key);
    if (stored === undefined) throw new MissingStoredFile(what, key);
    const file = path.join(folder, what === 'ZIP' ? 'pack.zip' : 'icon.png');
    await writeFile(file, stored.bytes);
    return file;
  };

  /** The stored manifest, valid and naming this item's id and version (code review, T010), or an error. */
  const storedManifest = async (item: ContentItemRecord): Promise<PackManifest> => {
    const stored = await content.get(packManifestPath(item.id));
    let parsed: unknown;
    try {
      parsed = stored === undefined ? undefined : JSON.parse(Buffer.from(stored.bytes).toString('utf8'));
    } catch {
      parsed = undefined;
    }
    if (parsed === undefined || !validator.packManifest(parsed).valid) throw new Error(STORED_MANIFEST_INVALID);
    const manifest = parsed as PackManifest;
    if (manifest.itemId !== item.id || manifest.version !== item.version) throw new Error(STORED_MANIFEST_INVALID);
    return manifest;
  };

  const backfillItem = async (item: ContentItemRecord, report: BackfillItemReport): Promise<void> => {
    const iconKey = item.iconStorageKey;
    const needPack = !(await content.exists(packManifestPath(item.id)));
    const needIcon = iconKey !== null && !(await content.exists(iconPath(item.id)));
    const packValuesMissing = item.packBytes === null || item.packFileCount === null;
    const iconValuesMissing = iconKey !== null && (item.iconBytes === null || item.iconSha256 === null);
    // The row step runs only for empty values, so the dry run plans exactly what the real run does (code review, T010).
    const needRow = packValuesMissing || iconValuesMissing;

    if (needPack && !(await uploads.exists(item.storageKey))) throw new MissingStoredFile('ZIP', item.storageKey);
    if (needIcon && !(await uploads.exists(iconKey))) throw new MissingStoredFile('icon', iconKey);
    // Read only, so a dry run checks it too: a manifest the real run would refuse fails here as well.
    const kept = !needPack && packValuesMissing ? await storedManifest(item) : undefined;

    const planned: BackfillStep[] = [...(needPack ? ['extract' as const] : []), ...(needIcon ? ['icon' as const] : []), ...(needRow ? ['row' as const] : [])];
    if (planned.length === 0) {
      report.outcome = 'skipped';
      return;
    }
    if (dryRun) {
      report.steps = planned;
      report.outcome = 'done';
      return;
    }

    const folder = await mkdtemp(path.join(deps.tempDir ?? tmpdir(), 'cms-backfill-'));
    try {
      const patch: ContentItemPatch = {};
      if (needPack) {
        const zipPath = await fetchToFile(folder, 'ZIP', item.storageKey);
        const input = { zipPath, itemId: item.id, version: item.version, store: content, limits };
        let extracted: ExtractedPack;
        try {
          extracted = await extract(input, { logger });
        } catch (error: unknown) {
          if (!(error instanceof PackConflictError)) throw error;
          // A half-written pack (no manifest, files already there): remove every key this ZIP maps to, then redo it.
          await deleteKeys(content, await packKeys(zipPath, item.id, limits, open), { logger });
          report.steps.push('clean');
          try {
            extracted = await extract(input, { logger });
          } catch (again: unknown) {
            throw again instanceof PackConflictError ? new Error(STILL_CONFLICTS) : again;
          }
        }
        report.steps.push('extract');
        patch.packBytes = extracted.manifest.totalBytes;
        patch.packFileCount = extracted.manifest.files.length;
      } else if (kept !== undefined) {
        patch.packBytes = kept.totalBytes;
        patch.packFileCount = kept.files.length;
      }
      if (needIcon) {
        let icon: Awaited<ReturnType<typeof storePackIcon>>;
        try {
          icon = await storePackIcon({ iconPath: await fetchToFile(folder, 'icon', iconKey), itemId: item.id, store: content });
        } catch (error: unknown) {
          if (error instanceof PackConflictError) throw new Error(ICON_APPEARED, { cause: error });
          // The write may have landed before it failed (a checksum that disagrees): remove it, as the upload does.
          if (!(error instanceof MissingStoredFile)) await deleteKeys(content, [iconPath(item.id)], { logger });
          throw error;
        }
        report.steps.push('icon');
        patch.iconBytes = icon.size;
        patch.iconSha256 = icon.sha256;
      } else if (iconValuesMissing) {
        const icon = await content.get(iconPath(item.id));
        if (icon === undefined) throw new Error('the public icon disappeared while the backfill ran; run it again');
        patch.iconBytes = icon.bytes.byteLength;
        patch.iconSha256 = sha256(icon.bytes);
      }
      // Only the values that were empty: a value already on the row is never overwritten. One that disagrees with the
      // pack or icon now in the content store is reported instead, and the row is left as it is (code review, T010).
      const changes: ContentItemPatch = {};
      for (const field of PATCH_FIELDS) {
        const value = patch[field];
        if (value === undefined) continue;
        const current = item[field];
        if (current === null) Object.assign(changes, { [field]: value });
        else if (current !== value) {
          throw new Error(`the row's ${field} (${String(current)}) differs from the content store's (${String(value)}); the row was left as it is: check the item by hand`);
        }
      }
      if (Object.keys(changes).length > 0) {
        if ((await repository.update(item.id, changes)) === undefined) throw new Error(ITEM_DELETED);
        report.steps.push('row');
      }
      report.outcome = 'done';
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };

  for (const item of await repository.findAll()) {
    const report: BackfillItemReport = {
      id: item.id,
      label: backfillLabel(item),
      outcome: 'failed',
      steps: [],
      noIcon: item.kind === 'lang' && item.iconStorageKey === null,
    };
    try {
      await backfillItem(item, report);
    } catch (error: unknown) {
      report.outcome = error instanceof MissingStoredFile ? 'missing' : 'failed';
      report.reason = error instanceof Error ? error.message : String(error);
    }
    items.push(report);
  }
  return { dryRun, items };
}

/** Any item failed or is missing a stored file: a person must look (exit 1). */
export const backfillNeedsAttention = (report: BackfillReport): boolean =>
  report.items.some((item) => item.outcome === 'failed' || item.outcome === 'missing');

const DONE_WORDS: Record<BackfillStep, string> = {
  clean: 'cleaned a half-written pack',
  extract: 'extracted the pack',
  icon: 'copied the icon',
  row: 'set the row',
};
const PLANNED_WORDS: Record<BackfillStep, string> = {
  clean: 'clean a half-written pack',
  extract: 'extract the pack',
  icon: 'copy the icon',
  row: 'set the row',
};

const itemLine = (item: BackfillItemReport, dryRun: boolean): string => {
  const head = `${item.id} ${item.label}`;
  switch (item.outcome) {
    case 'skipped':
      return `${head}: skipped (already complete)`;
    case 'done':
      return dryRun
        ? `${head}: would ${item.steps.map((step) => PLANNED_WORDS[step]).join(', ')}`
        : `${head}: done (${item.steps.map((step) => DONE_WORDS[step]).join(', ')})`;
    case 'failed':
    case 'missing':
      return `${head}: ${item.outcome}: ${item.reason ?? ''}`;
  }
};

/** The report's lines (contracts/backfill-packs.md "Output"). */
export function formatBackfillReport(report: BackfillReport): string[] {
  const lines: string[] = report.dryRun ? ['dry run: nothing is written'] : [];
  lines.push(...report.items.map((item) => itemLine(item, report.dryRun)));
  const noIcon = report.items.filter((item) => item.noIcon);
  if (noIcon.length > 0) {
    lines.push(`language packs with no icon (the app list hides them until they get one): ${String(noIcon.length)}`);
    lines.push(...noIcon.map((item) => `  ${item.id} ${item.label}`));
  }
  const total = (outcome: BackfillOutcome): string => String(report.items.filter((item) => item.outcome === outcome).length);
  lines.push(
    `${report.dryRun ? 'would do' : 'done'}: ${total('done')}, skipped: ${total('skipped')}, failed: ${total('failed')}, missing: ${total('missing')}`,
  );
  return lines;
}
