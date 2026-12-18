import type { EnginesRepository } from '@/features/engines';
import type { LanguagesRepository } from '@/features/languages';
import type { Logger } from '@/shared/http/logging';
import type { ObjectStore, StoredObject } from '@/shared/storage/object-store';
import { CodedConflictError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { PendingPackDeletionsRepository } from './content-items.pending.repository';
import { deletePublicFiles } from './content-items.public-files';
import {
  logicalKey,
  type ContentItemFilter,
  type ContentItemRecord,
  type ContentItemsRepository,
} from './content-items.repository';
import type {
  ContentItem,
  DeleteVersionResult,
  DemotionResult,
  PackReferences,
  PinningManifest,
  PromotionResult,
  SupersededReport,
} from './content-items.types';
import type { UpdateContentItemInput } from './content-items.validation';

export interface ContentItemsService {
  list: (filter?: ContentItemFilter) => Promise<ContentItem[]>;
  get: (id: string) => Promise<ContentItem>;
  update: (id: string, input: UpdateContentItemInput) => Promise<ContentItem>;
  promote: (id: string, by: string) => Promise<PromotionResult>;
  demote: (id: string, options: { dryRun: boolean; by: string }) => Promise<DemotionResult>;
  findSuperseded: () => Promise<SupersededReport>;
  /** Removes the superseded versions and deletes kept public files nobody uses any more (spec 035); `by` is recorded. */
  removeSuperseded: (by: string) => Promise<SupersededReport>;
  /**
   * Deletes one version (spec 035, CLT-213 AC10-AC12): refused (409 `VERSION_IS_PINNED`, #121) when a manifest pins
   * it, even with `force`; then (409 `VERSION_IS_LIVE`) when the live revision uses it, unless `force`; its public files
   * stay while a recent revision uses them.
   */
  deleteVersion: (id: string, options: { force: boolean; by: string }) => Promise<DeleteVersionResult>;
  /** The language pack's PNG icon. */
  icon: (id: string) => Promise<StoredObject>;
  /** Adds display titles to a record (used by uploads). */
  present: (row: ContentItemRecord) => Promise<ContentItem>;
}

export interface ContentItemsServiceDeps {
  repository: ContentItemsRepository;
  engines: Pick<EnginesRepository, 'findAll' | 'findCores'>;
  languages: Pick<LanguagesRepository, 'findAll'>;
  /** Spec 035: the pack versions the live and the recent revisions use; supplied by the revisions feature. */
  packReferences: () => Promise<PackReferences>;
  /**
   * #121: the manifests that pin each of these versions (only the pinned ones are in the map). A pinned version is
   * never deleted, forced or not, and never superseded. Wired to the game-manifests feature in src/app.ts.
   */
  pinnedBy?: (itemIds: readonly string[]) => Promise<ReadonlyMap<string, readonly PinningManifest[]>>;
  /** Spec 035: deleted versions whose public files are not all deleted yet. */
  pendingDeletions: Pick<PendingPackDeletionsRepository, 'add' | 'findAll' | 'remove'>;
  /** Blob storage; superseded clean-up deletes the removed versions' files. */
  objects?: Pick<ObjectStore, 'delete' | 'get'>;
  /** The public content store (spec 027): deleted versions' pack folders and icons. */
  contentObjects?: Pick<ObjectStore, 'list' | 'delete'>;
  logger?: Pick<Logger, 'warn'>;
  /** Called after a successful editorial change, e.g. to schedule a rebuild. */
  onChange?: (reason: string) => Promise<void>;
  now?: () => Date;
}

/** How many of the newest versions of a slot the clean-up always keeps (spec 035, CLT-213 AC13). */
export const KEEP_NEWEST = 2;

export const pinKey = (engineSlug: string, bookSlug: string, langCode: string, version: number): string =>
  `${engineSlug}|${bookSlug}|${langCode}|${String(version)}`;

export function createContentItemsService({
  repository,
  engines,
  languages,
  packReferences,
  pinnedBy = () => Promise.resolve(new Map()),
  pendingDeletions,
  objects,
  contentObjects,
  logger,
  onChange = () => Promise.resolve(),
  now = () => new Date(),
}: ContentItemsServiceDeps): ContentItemsService {
  /** Builds a mapper that adds engine, core and language display titles. */
  const presenter = async (): Promise<(row: ContentItemRecord) => ContentItem> => {
    const [engineRows, coreRows, languageRows] = await Promise.all([
      engines.findAll(),
      engines.findCores(),
      languages.findAll(),
    ]);
    const engineBySlug = new Map(engineRows.map((e) => [e.slug, e]));
    const coreTitle = new Map(coreRows.map((c) => [`${c.engineSlug}|${c.slug}`, c.title]));
    const languageName = new Map(languageRows.map((l) => [l.code, l.displayName]));

    return (row) => ({
      id: row.id,
      kind: row.kind,
      engineSlug: row.engineSlug,
      engineTitle: engineBySlug.get(row.engineSlug)?.title ?? row.engineSlug,
      engineHasCoreLevel: engineBySlug.get(row.engineSlug)?.hasCoreLevel ?? false,
      bookSlug: row.bookSlug || null,
      bookTitle: row.bookSlug ? (coreTitle.get(`${row.engineSlug}|${row.bookSlug}`) ?? row.bookSlug) : null,
      langCode: row.langCode || null,
      languageDisplayName: row.langCode ? (languageName.get(row.langCode) ?? row.langCode) : null,
      version: row.version,
      versionNotes: row.versionNotes,
      status: row.status,
      size: row.size,
      filename: row.filename,
      hasIcon: row.iconStorageKey !== null,
      uploadedBy: row.uploadedBy,
      promotedBy: row.promotedBy,
      promotedAt: row.promotedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    });
  };

  const requireItem = async (id: string): Promise<ContentItemRecord> => {
    const row = await repository.findById(id);
    if (!row) throw new NotFoundError(`Content item ${id} not found`);
    return row;
  };

  const updated = async (id: string, patch: Parameters<ContentItemsRepository['update']>[1]) => {
    const row = await repository.update(id, patch);
    if (!row) throw new NotFoundError(`Content item ${id} not found`);
    return row;
  };

  /** Production items that depend on `item`: engine → its core + lang items, core → its lang items. */
  const productionDependents = async (item: ContentItemRecord): Promise<ContentItemRecord[]> => {
    if (item.kind === 'lang') return [];
    const rows = await repository.findAll({ engineSlug: item.engineSlug, status: 'production' });
    return item.kind === 'engine'
      ? rows.filter((row) => row.kind !== 'engine')
      : rows.filter((row) => row.kind === 'lang' && row.bookSlug === item.bookSlug);
  };

  /**
   * Spec 035 (CLT-213 AC13): a version is superseded when it is development (production stays until CLT-223 retires the
   * old flow), not among the newest 2 versions of its slot, unused by the last 10 revisions and, since #121, pinned by
   * no manifest.
   */
  const superseded = async (): Promise<{ scanned: number; rows: ContentItemRecord[]; all: ContentItemRecord[] }> => {
    const [all, references] = await Promise.all([repository.findAll(), packReferences()]);
    const pinned = await pinnedBy(all.map((row) => row.id));
    const slots = new Map<string, ContentItemRecord[]>();
    for (const row of all) slots.set(logicalKey(row), [...(slots.get(logicalKey(row)) ?? []), row]);
    const newest = new Set<string>();
    for (const versions of slots.values()) {
      // Newest first, the greater id winning a tie: the order pickLiveVersion uses (spec 029).
      const ordered = [...versions].sort((a, b) => b.version - a.version || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
      for (const row of ordered.slice(0, KEEP_NEWEST)) newest.add(row.id);
    }
    const rows = all.filter((row) => row.status === 'development' && !newest.has(row.id) && !references.recent.has(row.id) && !pinned.has(row.id));
    return { scanned: all.length, rows, all };
  };

  /** #121: each pinned version with the manifests that pin it (one read for the whole list). */
  const withPins = async (items: ContentItem[]): Promise<ContentItem[]> => {
    const pinned = await pinnedBy(items.map((item) => item.id));
    return items.map((item) => {
      const manifests = pinned.get(item.id);
      return manifests === undefined || manifests.length === 0 ? item : { ...item, pinnedBy: [...manifests] };
    });
  };

  const withPinsOf = async (item: ContentItem): Promise<ContentItem> => (await withPins([item]))[0] ?? item;

  /** #121 (Q6): a pinned version would leave its manifests with a missing pin; force does not skip this. */
  const pinnedConflict = (row: ContentItemRecord, manifests: readonly PinningManifest[]): CodedConflictError =>
    new CodedConflictError(
      'VERSION_IS_PINNED',
      `Version ${String(row.version)} is pinned by ${manifests.length === 0 ? 'a manifest' : manifests.map((manifest) => `"${manifest.name}"`).join(', ')}. Move those pins to another version first.`,
      { manifests: manifests.map(({ id: manifestId, name, langCode }) => ({ id: manifestId, name, langCode })) },
    );

  /** Best effort: a file that cannot be deleted is logged, never surfaced to the caller (FR-011). */
  const deleteObjects = async (rows: ContentItemRecord[]): Promise<void> => {
    const keys = rows.flatMap((row) => [row.storageKey, ...(row.iconStorageKey ? [row.iconStorageKey] : [])]);
    for (const key of keys) {
      try {
        await objects?.delete(key);
      } catch (error: unknown) {
        logger?.warn('could not delete a stored object', { key, err: error instanceof Error ? error.message : String(error) });
      }
    }
  };

  const silent: Pick<Logger, 'warn'> = { warn: () => undefined };

  /** Deletes a version's public files unless a recent revision uses it; forgets the pending deletion once all are gone. */
  const clearPublicFiles = async (itemId: string): Promise<void> => {
    if (contentObjects === undefined) return;
    if (await deletePublicFiles(contentObjects, itemId, { logger: logger ?? silent })) await pendingDeletions.remove([itemId]);
  };

  const report = async (scanned: number, rows: ContentItemRecord[]): Promise<SupersededReport> => {
    const present = await presenter();
    return { scanned, freedBytes: rows.reduce((sum, row) => sum + row.size, 0), items: rows.map(present) };
  };

  return {
    list: async (filter) => {
      const [rows, present] = await Promise.all([repository.findAll(filter), presenter()]);
      return withPins(rows.map(present));
    },

    get: async (id) => withPinsOf((await presenter())(await requireItem(id))),

    update: async (id, input) => {
      await requireItem(id);
      const row = await updated(id, { versionNotes: input.versionNotes });
      await onChange('version notes updated');
      return withPinsOf((await presenter())(row));
    },

    promote: async (id, by) => {
      const item = await requireItem(id);
      const present = await presenter();
      if (item.status === 'production') return { item: present(item), replaced: null };

      const at = now();
      const current = (await repository.findAll({ kind: item.kind, engineSlug: item.engineSlug, status: 'production' }))
        .find((row) => logicalKey(row) === logicalKey(item));
      const replaced = current
        ? await updated(current.id, {
            status: 'development',
            promotedBy: null,
            promotedAt: null,
            demotedBy: by,
            demotedAt: at,
          })
        : null;
      const promoted = await updated(id, {
        status: 'production',
        promotedBy: by,
        promotedAt: at,
        lastPromotedBy: by,
        lastPromotedAt: at,
        demotedBy: null,
        demotedAt: null,
      });
      await onChange('item promoted');
      return { item: present(promoted), replaced: replaced ? present(replaced) : null };
    },

    demote: async (id, { dryRun, by }) => {
      const item = await requireItem(id);
      if (item.status !== 'production') throw new ConflictError('Content item is not in production');
      const dependents = await productionDependents(item);
      const present = await presenter();
      if (dryRun) return { dryRun, item: present(item), cascaded: dependents.map(present) };

      const patch = { status: 'development' as const, promotedBy: null, promotedAt: null, demotedBy: by, demotedAt: now() };
      const demoted = await updated(item.id, patch);
      const cascaded = await Promise.all(dependents.map((row) => updated(row.id, patch)));
      await onChange('item demoted');
      return { dryRun, item: present(demoted), cascaded: cascaded.map(present) };
    },

    findSuperseded: async () => {
      const { scanned, rows } = await superseded();
      return report(scanned, rows);
    },

    present: async (row) => (await presenter())(row),

    deleteVersion: async (id, { force, by }) => {
      const row = await requireItem(id);
      const manifests = (await pinnedBy([id])).get(id);
      if (manifests !== undefined && manifests.length > 0) throw pinnedConflict(row, manifests);
      const references = await packReferences();
      const usedByLiveRevision = references.live.has(id);
      if (usedByLiveRevision && !force) {
        throw new CodedConflictError(
          'VERSION_IS_LIVE',
          `Version ${String(row.version)} is used by the live revision ${String(references.liveRevision)}. Publish without it first, or delete it with force=true and publish again.`,
          { liveRevision: references.liveRevision },
        );
      }
      const item = (await presenter())(row);
      // Recorded before the row goes, so a crash in between never leaves public files nobody knows about (research R4).
      await pendingDeletions.add({ itemId: id, deletedBy: by, deletedAt: now() });
      // The repository checks the pins again with the delete itself (#121 review): a pin stored since the check above
      // keeps the row, and nothing stays pending for it.
      if ((await repository.deleteUnpinned([id])).pinned.length > 0) {
        await pendingDeletions.remove([id]);
        throw pinnedConflict(row, (await pinnedBy([id])).get(id) ?? []);
      }
      await deleteObjects([row]);
      // Read again now the row is gone (T010): a publish that started later cannot list the version, but one that is
      // running, or that finished since the first read, may.
      const after = await packReferences();
      const publicFilesKept = after.publishRunning || after.recent.has(id) || references.recent.has(id);
      if (!publicFilesKept) await clearPublicFiles(id);
      await onChange('version deleted');
      return { item, publicFilesKept, usedByLiveRevision };
    },

    icon: async (id) => {
      const row = await requireItem(id);
      const icon = row.iconStorageKey ? await objects?.get(row.iconStorageKey) : undefined;
      if (!icon) throw new NotFoundError(`Content item ${id} has no icon`);
      return icon;
    },

    removeSuperseded: async (by) => {
      const { scanned, rows: candidates, all } = await superseded();
      const at = now();
      // Recorded first, like a single delete, so public files that cannot be deleted now are tried again next time.
      for (const row of candidates) await pendingDeletions.add({ itemId: row.id, deletedBy: by, deletedAt: at });
      // The repository checks the pins again with the delete (#121 review): a version pinned since the scan stays, is
      // not pending and is not reported.
      const { pinned } = await repository.deleteUnpinned(candidates.map((row) => row.id));
      if (pinned.length > 0) await pendingDeletions.remove(pinned);
      const kept = new Set(pinned);
      const rows = candidates.filter((row) => !kept.has(row.id));
      const result = await report(scanned, rows);
      await deleteObjects(rows);
      const removed = new Set(rows.map((row) => row.id));
      // Read again now the rows are gone (T010). While a publish runs, every public file stays pending for next time.
      const references = await packReferences();
      if (references.publishRunning) {
        if (rows.length > 0) await onChange('superseded versions removed');
        return result;
      }
      for (const row of rows) if (!references.recent.has(row.id)) await clearPublicFiles(row.id);
      // Kept public files of earlier deletes (spec 035 FR-014): gone once the row is gone and no recent revision uses them.
      const remaining = new Set(all.map((row) => row.id));
      for (const deletion of await pendingDeletions.findAll()) {
        if (removed.has(deletion.itemId) || remaining.has(deletion.itemId) || references.recent.has(deletion.itemId)) continue;
        await clearPublicFiles(deletion.itemId);
      }
      if (rows.length > 0) await onChange('superseded versions removed');
      return result;
    },
  };
}
