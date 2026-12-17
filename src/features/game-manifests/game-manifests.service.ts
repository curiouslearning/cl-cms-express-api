import { randomUUID } from 'node:crypto';
import type { LanguageAppsInputs } from '@/features/language-apps';
import { CodedConflictError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import type { GameManifestFilter, GameManifestsRepository, StoredGameManifest } from './game-manifests.repository';
import type { GameManifest, GameManifestSummary } from './game-manifests.types';
import { manifestNameSchema, type CreateGameManifestInput, type UpdateGameManifestInput } from './game-manifests.validation';
import { summarizeGameManifest, viewGameManifest } from './game-manifests.view';

/** What the manifests feature needs to know of a language (wired in src/app.ts). */
export interface ManifestLanguage {
  code: string;
  displayName: string;
  status: string;
}

export interface GameManifestsDeps {
  repository: GameManifestsRepository;
  /** A language by code; undefined when there is none. */
  language: (code: string) => Promise<ManifestLanguage | undefined>;
  /** The loaded packs, engines and books the given languages' manifests are shown from (the language apps inputs). */
  slots: (langCodes: readonly string[]) => Promise<LanguageAppsInputs>;
  now?: () => Date;
  newId?: () => string;
}

export interface GameManifestsService {
  /** Every manifest, or those of one language and/or purpose, in list order, as summaries. */
  list: (filter: GameManifestFilter) => Promise<GameManifestSummary[]>;
  get: (id: string) => Promise<GameManifest>;
  /** The language manifest of a language. */
  getLanguage: (code: string) => Promise<GameManifest>;
  create: (input: CreateGameManifestInput, by: string) => Promise<GameManifest>;
  update: (id: string, input: UpdateGameManifestInput, by: string) => Promise<GameManifest>;
  remove: (id: string, expectedVersion: number | undefined) => Promise<void>;
}

const notFound = (id: string): NotFoundError => new NotFoundError(`Manifest "${id}" not found`);

/** 409 `MANIFEST_CHANGED` when a change was based on a version that is no longer the current one (research R6). */
export function assertVersion(current: StoredGameManifest, expectedVersion: number | undefined): void {
  if (expectedVersion === undefined || expectedVersion === current.manifest.version) return;
  throw new CodedConflictError(
    'MANIFEST_CHANGED',
    `This manifest changed since you loaded it: it is at version ${String(current.manifest.version)}. Load it again and redo the change`,
    { version: current.manifest.version },
  );
}

/** The manifests' rules (#121): versions, who and when, the one language manifest per language. */
export function createGameManifestsService({
  repository,
  language,
  slots,
  now = () => new Date(),
  newId = randomUUID,
}: GameManifestsDeps): GameManifestsService {
  const view = async (stored: StoredGameManifest): Promise<GameManifest> =>
    viewGameManifest(stored, await slots([stored.manifest.langCode]));

  const load = async (id: string): Promise<StoredGameManifest> => {
    const manifest = await repository.findById(id);
    if (!manifest) throw notFound(id);
    return { manifest, entries: await repository.findEntries([id]) };
  };

  /** A locked change of the manifest's own fields; nothing changed → no new version. */
  const change = async (
    id: string,
    expectedVersion: number | undefined,
    by: string,
    edit: (current: StoredGameManifest) => Partial<Pick<StoredGameManifest['manifest'], 'name' | 'description'>>,
  ): Promise<GameManifest> => {
    const stored = await repository.write(id, (current) => {
      assertVersion(current, expectedVersion);
      const fields = edit(current);
      const changed = Object.entries(fields).some(([key, value]) => current.manifest[key as keyof typeof fields] !== value);
      if (!changed) return Promise.resolve(undefined);
      return Promise.resolve({
        manifest: { ...current.manifest, ...fields, version: current.manifest.version + 1, updatedAt: now(), updatedBy: by },
        entries: current.entries,
      });
    });
    if (!stored) throw notFound(id);
    return view(stored);
  };

  return {
    list: async (filter) => {
      const manifests = await repository.findAll(filter);
      if (manifests.length === 0) return [];
      const [entries, inputs] = await Promise.all([
        repository.findEntries(manifests.map((manifest) => manifest.id)),
        slots([...new Set(manifests.map((manifest) => manifest.langCode))]),
      ]);
      return manifests.map((manifest) =>
        summarizeGameManifest({ manifest, entries: entries.filter((entry) => entry.manifestId === manifest.id) }, inputs),
      );
    },

    get: async (id) => view(await load(id)),

    getLanguage: async (code) => {
      if (!(await language(code))) throw new NotFoundError(`Language "${code}" not found`);
      const manifest = await repository.findLanguageManifest(code);
      if (!manifest) throw new NotFoundError(`The language "${code}" has no language manifest yet; it is made at the next start`);
      return view({ manifest, entries: await repository.findEntries([manifest.id]) });
    },

    create: async (input, by) => {
      const target = await language(input.langCode);
      if (!target) throw new NotFoundError(`Language "${input.langCode}" not found`);
      if (input.purpose === 'language') {
        throw new UnprocessableEntityError('LANGUAGE_PURPOSE', 'A language has exactly one language manifest, made with the language; create a study, pilot or other manifest');
      }
      if (target.status === 'retired') {
        throw new CodedConflictError('LANGUAGE_RETIRED', `The language "${input.langCode}" is retired; reactivate it to give it new manifests`);
      }
      const at = now();
      const created = await repository.insert({
        manifest: {
          id: newId(),
          purpose: input.purpose,
          langCode: input.langCode,
          name: manifestNameSchema.parse(input.name),
          description: input.description ?? '',
          version: 1,
          createdAt: at,
          createdBy: by,
          updatedAt: at,
          updatedBy: by,
        },
        entries: [],
      });
      // A random id that is taken, or a language manifest, cannot happen here; fail loudly if it ever does.
      if (typeof created === 'string') throw new Error(`Creating a manifest failed: ${created}`);
      return view(created);
    },

    update: (id, input, by) =>
      change(id, input.expectedVersion, by, () => ({
        ...(input.name === undefined ? {} : { name: manifestNameSchema.parse(input.name) }),
        ...(input.description === undefined ? {} : { description: input.description }),
      })),

    remove: async (id, expectedVersion) => {
      const removed = await repository.remove(id, (current) => {
        if (current.manifest.purpose === 'language') {
          throw new CodedConflictError('LANGUAGE_MANIFEST', 'A language manifest cannot be deleted: a language always has its one language manifest');
        }
        assertVersion(current, expectedVersion);
      });
      if (!removed) throw notFound(id);
    },
  };
}
