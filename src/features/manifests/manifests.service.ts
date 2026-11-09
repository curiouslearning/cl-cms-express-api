import { randomUUID } from 'node:crypto';
import type { ContentItemsRepository } from '@/features/content-items';
import { pinKey } from '@/features/content-items';
import type { EnginesRepository } from '@/features/engines';
import type { LanguagesRepository } from '@/features/languages';
import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type { ManifestPatch, ManifestRecord, ManifestsRepository } from './manifests.repository';
import { allDevelopmentEntries, sameEntries } from './manifests.reconcile';
import { buildResolveContext, resolveEntry, type ResolveContext } from './manifests.resolve';
import {
  ALL_DEVELOPMENT_MANIFEST_NAME,
  type Manifest,
  type ManifestEntry,
  type ManifestEntryView,
  type ResolvedEntry,
  type ResolvedEntryView,
  type ManifestSummary,
  type ManifestType,
  type ManifestValidation,
} from './manifests.types';
import type { CreateManifestInput, UpdateManifestInput } from './manifests.validation';

export interface ManifestsService {
  list: () => Promise<ManifestSummary[]>;
  get: (id: string) => Promise<Manifest>;
  create: (input: CreateManifestInput, by: string) => Promise<Manifest>;
  update: (id: string, input: UpdateManifestInput, by: string) => Promise<Manifest>;
  remove: (id: string) => Promise<void>;
  validate: (entries: ManifestEntry[]) => Promise<ManifestValidation>;
  exists: (id: string) => Promise<boolean>;
  /** Id of the protected all-development manifest, or null when it does not exist. */
  allDevelopmentId: () => Promise<string | null>;
  /**
   * Creates the protected all-development manifest if missing and makes it list exactly the
   * tiles with something in development. Never calls `onChange`, so it cannot loop.
   */
  reconcileAllDevelopment: () => Promise<{ changed: boolean; entryCount: number }>;
  /**
   * Adds a development entry for a tile unless it is already listed (POC auto-add). Never calls
   * `onChange`: the upload that triggers it already scheduled a rebuild. The protected manifest is
   * owned by reconciliation, and language manifests of another language are left alone.
   * Resolves to whether the tile is now listed.
   */
  addDevelopmentEntry: (
    id: string,
    tile: Pick<ManifestEntry, 'engineSlug' | 'bookSlug' | 'langCode'>,
    by: string,
  ) => Promise<boolean>;
  /** `engine|book|lang|version` keys of every pinned entry, which cleanup must keep. */
  pinnedVersions: () => Promise<Set<string>>;
}

export interface ManifestsServiceDeps {
  repository: ManifestsRepository;
  engines: Pick<EnginesRepository, 'findAll' | 'findCores'>;
  languages: Pick<LanguagesRepository, 'findAll' | 'findByCode'>;
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  /** Called after a manifest is deleted, e.g. to repoint users' auto-add target. */
  onDeleted?: (deletedId: string, fallbackId: string | null) => Promise<void>;
  /** Called after a successful editorial change, e.g. to schedule a rebuild. */
  onChange?: (reason: string) => Promise<void>;
  /** Base URL of the PUBLIC bucket, for each manifest's `publicUrl`; supplied by publishing. */
  publicBaseUrl?: () => Promise<string>;
  now?: () => Date;
  generateId?: () => string;
}

const toEntryView = (entry: ManifestEntry): ManifestEntryView => ({ ...entry, bookSlug: entry.bookSlug || null });

const toResolvedView = (resolved: ResolvedEntry): ResolvedEntryView => ({
  ...resolved,
  entry: toEntryView(resolved.entry),
});

/** Inputs needed to present manifests: live inventory plus the public bucket's base URL. */
interface Presentation {
  ctx: ResolveContext;
  publicBase: string;
}

/** Author recorded for writes the CMS makes on its own (reconciliation). */
const SYSTEM = 'system';

export const isProtectedManifest = (m: Pick<ManifestRecord, 'type' | 'name'>): boolean =>
  m.type === 'other' && m.name === ALL_DEVELOPMENT_MANIFEST_NAME;

/** A language manifest may only list entries of its own language. */
function assertEntriesMatchLanguage(type: ManifestType, langCode: string, entries: ManifestEntry[]): void {
  if (type !== 'language') return;
  const bad = entries.find((e) => e.langCode !== langCode);
  if (bad) {
    const ref = bad.bookSlug ? `${bad.engineSlug}/${bad.bookSlug}` : bad.engineSlug;
    throw new BadRequestError(
      `Entry ${ref} has language "${bad.langCode}" but this manifest is for "${langCode}"`,
    );
  }
}

export function createManifestsService({
  repository,
  engines,
  languages,
  contentItems,
  onDeleted = () => Promise.resolve(),
  onChange = () => Promise.resolve(),
  publicBaseUrl = () => Promise.resolve(''),
  now = () => new Date(),
  generateId = randomUUID,
}: ManifestsServiceDeps): ManifestsService {
  const context = async (): Promise<ResolveContext> => {
    const [engineRows, cores, languageRows, items] = await Promise.all([
      engines.findAll(),
      engines.findCores(),
      languages.findAll(),
      contentItems.findAll(),
    ]);
    return buildResolveContext({ engines: engineRows, cores, languages: languageRows, items });
  };

  const presentation = async (): Promise<Presentation> => {
    const [ctx, publicBase] = await Promise.all([context(), publicBaseUrl()]);
    return { ctx, publicBase };
  };

  const summarize = (m: ManifestRecord, { ctx, publicBase }: Presentation): Manifest => {
    const resolved = m.entries.map((e) => resolveEntry(ctx, e));
    return {
      id: m.id,
      type: m.type,
      name: m.name,
      langCode: m.langCode || null,
      displayName: m.displayName,
      displayNameNative: m.displayNameNative,
      description: m.description,
      enabled: m.enabled,
      devOnly: m.type === 'other',
      protected: isProtectedManifest(m),
      entryCount: resolved.length,
      devEntryCount: resolved.filter((r) => r.development).length,
      brokenEntryCount: resolved.filter((r) => !r.valid).length,
      publicUrl: `${publicBase}/static/manifests/${m.id}.json`,
      updatedBy: m.updatedBy,
      updatedAt: m.updatedAt.toISOString(),
      createdAt: m.createdAt.toISOString(),
      entries: m.entries.map(toEntryView),
      resolved: resolved.map(toResolvedView),
    };
  };

  const requireManifest = async (id: string): Promise<ManifestRecord> => {
    const row = await repository.findById(id);
    if (!row) throw new NotFoundError(`Manifest ${id} not found`);
    return row;
  };

  const assertUnique = async (candidate: Pick<ManifestRecord, 'type' | 'name' | 'langCode'>, selfId?: string) => {
    const others = (await repository.findAll()).filter((m) => m.id !== selfId);
    if (candidate.type === 'language' && others.some((m) => m.type === 'language' && m.langCode === candidate.langCode)) {
      throw new ConflictError(`A language manifest for "${candidate.langCode}" already exists`);
    }
    if (isProtectedManifest(candidate) && others.some(isProtectedManifest)) {
      throw new ConflictError(`The "${ALL_DEVELOPMENT_MANIFEST_NAME}" manifest already exists`);
    }
  };

  const detail = async (row: ManifestRecord): Promise<Manifest> => summarize(row, await presentation());

  /** A retired language takes no NEW language manifest (CLT-122); existing manifests and unknown codes are left as they are. */
  const assertNotRetired = async (langCode: string): Promise<void> => {
    if ((await languages.findByCode(langCode))?.status === 'retired') throw new ConflictError(`Language "${langCode}" is retired`);
  };

  return {
    list: async () => {
      const [rows, shown] = await Promise.all([repository.findAll(), presentation()]);
      return rows.map((row) => {
        const { entries: _entries, resolved: _resolved, ...summary } = summarize(row, shown);
        return summary;
      });
    },

    get: async (id) => detail(await requireManifest(id)),

    create: async (input, by) => {
      const langCode = input.type === 'language' ? input.langCode : '';
      assertEntriesMatchLanguage(input.type, langCode, input.entries);
      if (input.type === 'language') await assertNotRetired(langCode);
      await assertUnique({ type: input.type, name: input.name, langCode });
      const at = now();
      const row = await repository.insert({ ...input, id: generateId(), langCode, updatedBy: by, createdAt: at, updatedAt: at });
      await onChange('manifest created');
      return detail(row);
    },

    update: async (id, input, by) => {
      const existing = await requireManifest(id);
      if (isProtectedManifest(existing)) {
        throw new ConflictError(`The "${ALL_DEVELOPMENT_MANIFEST_NAME}" manifest is protected and cannot be edited`);
      }
      const type = input.type ?? existing.type;
      const langCode = type === 'language' ? (input.langCode ?? existing.langCode) : '';
      if (type === 'language' && !langCode) throw new BadRequestError('Language manifests need a langCode');
      const entries = input.entries ?? existing.entries;
      assertEntriesMatchLanguage(type, langCode, entries);
      // Only a manifest that newly points at a language is refused; one that already did keeps working.
      if (type === 'language' && (existing.type !== 'language' || langCode !== existing.langCode)) await assertNotRetired(langCode);
      await assertUnique({ type, name: input.name ?? existing.name, langCode }, id);

      const patch: ManifestPatch = { type, langCode, entries, updatedBy: by, updatedAt: now() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.displayName !== undefined) patch.displayName = input.displayName;
      if (input.displayNameNative !== undefined) patch.displayNameNative = input.displayNameNative;
      if (input.description !== undefined) patch.description = input.description;
      if (input.enabled !== undefined) patch.enabled = input.enabled;
      const row = await repository.update(id, patch);
      if (!row) throw new NotFoundError(`Manifest ${id} not found`);
      await onChange('manifest updated');
      return detail(row);
    },

    remove: async (id) => {
      const existing = await requireManifest(id);
      if (isProtectedManifest(existing)) {
        throw new ConflictError(`The "${ALL_DEVELOPMENT_MANIFEST_NAME}" manifest is protected and cannot be deleted`);
      }
      await repository.deleteById(id);
      const fallback = (await repository.findAll()).find(isProtectedManifest);
      await onDeleted(id, fallback?.id ?? null);
      await onChange('manifest deleted');
    },

    validate: async (entries) => {
      const ctx = await context();
      const resolved = entries.map((e) => resolveEntry(ctx, e));
      return {
        resolved: resolved.map(toResolvedView),
        brokenCount: resolved.filter((r) => !r.valid).length,
        devCount: resolved.filter((r) => r.development).length,
      };
    },

    exists: async (id) => (await repository.findById(id)) !== undefined,

    allDevelopmentId: async () => (await repository.findAll()).find(isProtectedManifest)?.id ?? null,

    addDevelopmentEntry: async (id, tile, by) => {
      const manifest = await repository.findById(id);
      if (!manifest) return false;
      const listed = manifest.entries.some(
        (e) => e.engineSlug === tile.engineSlug && e.bookSlug === tile.bookSlug && e.langCode === tile.langCode,
      );
      if (listed || isProtectedManifest(manifest)) return listed;
      if (manifest.type === 'language' && manifest.langCode !== tile.langCode) return false;
      const entry: ManifestEntry = {
        ...tile,
        channel: 'development',
        pinnedVersion: null,
        title: null,
        userType: null,
        cacheable: true,
      };
      await repository.update(id, { entries: [...manifest.entries, entry], updatedBy: by, updatedAt: now() });
      return true;
    },

    reconcileAllDevelopment: async () => {
      const [rows, ctx] = await Promise.all([repository.findAll(), context()]);
      const desired = allDevelopmentEntries(ctx);
      const existing = rows.find(isProtectedManifest);
      const at = now();
      if (!existing) {
        await repository.insert({
          id: generateId(),
          type: 'other',
          name: ALL_DEVELOPMENT_MANIFEST_NAME,
          langCode: '',
          displayName: '',
          displayNameNative: '',
          description: 'Every development upload, added automatically',
          enabled: true,
          entries: desired,
          updatedBy: SYSTEM,
          createdAt: at,
          updatedAt: at,
        });
        return { changed: true, entryCount: desired.length };
      }
      if (existing.enabled && sameEntries(existing.entries, desired)) {
        return { changed: false, entryCount: desired.length };
      }
      await repository.update(existing.id, { enabled: true, entries: desired, updatedBy: SYSTEM, updatedAt: at });
      return { changed: true, entryCount: desired.length };
    },

    pinnedVersions: async () => {
      const keys = new Set<string>();
      for (const m of await repository.findAll()) {
        for (const e of m.entries) {
          if (e.pinnedVersion !== null) keys.add(pinKey(e.engineSlug, e.bookSlug, e.langCode, e.pinnedVersion));
        }
      }
      return keys;
    },
  };
}
