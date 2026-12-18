import { assemblePublishedApps, type LanguageAppsInputs } from '@/features/language-apps';
import { assertContentKey, languagePath } from '@/features/v2-format';
import { generateV2Files, V2GenerateError, type V2SnapshotLanguageFields } from '@/features/v2-publish';
import { ServiceUnavailableError, UnprocessableEntityError } from '@/shared/http/errors';
import type { ObjectStore } from '@/shared/storage/object-store';
import type { GameManifestRecord, StoredGameManifest } from './game-manifests.repository';

/**
 * The QA location (#122): where promoting a manifest writes its file, for a QA build of the parent app. One root in the
 * content bucket, set once (`buildCms({ revisions: { qaRoot } })`); the reading contract is still to be confirmed with
 * the parent app team (`docs/game-developer-spec/parent-app-contract.md`, section 17, "QA builds").
 */
export const DEFAULT_QA_ROOT = 'static/qa';

/** The live files' root (`static/v2/…`): the QA root is never it or inside it. */
const LIVE_ROOT = 'static/v2';

export const qaManifestPath = (root: string, id: string): string => `${root}/manifests/${id}.json`;
export const qaIndexPath = (root: string): string => `${root}/index.json`;

/** QA files change at every promote and move back: never cached, so no CDN purge is needed. */
const QA_CACHE_CONTROL = 'no-cache';
const JSON_TYPE = 'application/json';

/**
 * Throws unless `root` is a content key (no trailing slash, no `..`) outside the live files, so a live app is never
 * pointed at what a promote writes. Called when the CMS is built: a wrong root stops the start.
 */
export function assertQaRoot(root: string): void {
  const refuse = (why: string): never => {
    throw new Error(`The QA root "${root}" ${why}`);
  };
  if (root.endsWith('/')) refuse('must not end with a slash');
  try {
    assertContentKey(qaIndexPath(root));
  } catch {
    refuse('is not a path of the content bucket (static/…)');
  }
  if (root.split('/').some((segment) => segment === '..' || segment === '.')) refuse('must not hold . or .. segments');
  if (root === LIVE_ROOT || root.startsWith(`${LIVE_ROOT}/`)) refuse(`must be outside the live files (${LIVE_ROOT}/)`);
}

export interface QaLocation {
  /**
   * Writes the manifest's file: its games as Publish would write them, `revision` = the manifest's version. 422
   * `NOTHING_TO_PROMOTE` when no game would ship; 503 `SERVICE_UNAVAILABLE` when the bucket refuses.
   */
  write: (stored: StoredGameManifest) => Promise<void>;
  /** Deletes the manifest's file (idempotent); 503 when the bucket refuses. */
  remove: (id: string) => Promise<void>;
  /** Rewrites the index from the manifests in QA now; 503 when the bucket refuses. */
  refreshIndex: () => Promise<void>;
}

export interface QaLocationDeps {
  objects: Pick<ObjectStore, 'putBytes' | 'delete'>;
  /** Default {@link DEFAULT_QA_ROOT}; checked by {@link assertQaRoot}. */
  root?: string;
  /** A language with the fields a language file needs; undefined when there is none. */
  language: (code: string) => Promise<V2SnapshotLanguageFields | undefined>;
  /** The language apps inputs (packs, engines, books) of these languages. */
  slots: (langCodes: readonly string[]) => Promise<LanguageAppsInputs>;
  /** The manifests in QA, in list order (`repository.findAll({ state: 'qa' })`). */
  inQa: () => Promise<GameManifestRecord[]>;
  now?: () => Date;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const unavailable = (what: string, error: unknown): ServiceUnavailableError =>
  new ServiceUnavailableError(`The QA location could not be ${what}: ${messageOf(error)}. Try again later`);

export function createQaLocation({ objects, root = DEFAULT_QA_ROOT, language, slots, inQa, now = () => new Date() }: QaLocationDeps): QaLocation {
  assertQaRoot(root);
  const encoder = new TextEncoder();

  const put = async (key: string, value: unknown): Promise<void> => {
    try {
      await objects.putBytes(key, encoder.encode(JSON.stringify(value)), JSON_TYPE, { cacheControl: QA_CACHE_CONTROL });
    } catch (error: unknown) {
      throw unavailable('written', error);
    }
  };

  /** The language file of one manifest, as Publish makes one; undefined when no game would ship. */
  const fileOf = async ({ manifest, entries }: StoredGameManifest): Promise<string | undefined> => {
    const target = await language(manifest.langCode);
    if (!target) throw new Error(`The manifest "${manifest.id}" is of the unknown language "${manifest.langCode}"`);
    const inputs = await slots([manifest.langCode]);
    // The state is what it will be in QA: the publish rule leaves Development out. A language under test is often still
    // a draft, so it is taken as active here: only this file is kept, never an index entry.
    const apps = assemblePublishedApps(inputs, manifest.langCode, {
      langCode: manifest.langCode,
      id: manifest.id,
      version: manifest.version,
      // Written as QA: the file is what the manifest will be once promoted (the state is stored after the file).
      state: 'qa',
      entries,
    });
    let files: ReadonlyMap<string, string>;
    try {
      files = generateV2Files({
        revision: manifest.version,
        publishedAt: now().toISOString(),
        languages: [{ language: { ...target, status: 'active' }, apps }],
      });
    } catch (error: unknown) {
      if (!(error instanceof V2GenerateError)) throw error;
      throw new UnprocessableEntityError('V2_INVALID_FILE', `The QA file of this manifest is invalid: ${error.message}`, { file: error.file, issues: error.issues });
    }
    return files.get(languagePath(manifest.langCode));
  };

  return {
    write: async (stored) => {
      const text = await fileOf(stored);
      if (text === undefined) {
        throw new UnprocessableEntityError('NOTHING_TO_PROMOTE', 'No game of this manifest would ship (each is off or has a problem): a QA build would have nothing to load');
      }
      try {
        await objects.putBytes(qaManifestPath(root, stored.manifest.id), encoder.encode(text), JSON_TYPE, { cacheControl: QA_CACHE_CONTROL });
      } catch (error: unknown) {
        throw unavailable('written', error);
      }
    },

    remove: async (id) => {
      try {
        await objects.delete(qaManifestPath(root, id));
      } catch (error: unknown) {
        throw unavailable('cleared', error);
      }
    },

    refreshIndex: async () => {
      const manifests = await inQa();
      await put(qaIndexPath(root), {
        updatedAt: now().toISOString(),
        manifests: manifests.map(({ id, purpose, langCode, name, version }) => ({ id, purpose, langCode, name, version, path: qaManifestPath(root, id) })),
      });
    },
  };
}
