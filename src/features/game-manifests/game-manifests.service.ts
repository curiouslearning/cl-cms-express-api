import { randomUUID } from 'node:crypto';
import { assembleManifestApps, type LanguageApp, type LanguageAppsInputs, type ManifestEntryPins, type PublishedManifest } from '@/features/language-apps';
import type { ContentItemRecord } from '@/features/content-items';
import { SESSION_ONLY_MESSAGE } from '@/shared/auth/auth';
import { AppError, BadRequestError, CodedConflictError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import type {
  GameManifestEntryRecord,
  GameManifestFilter,
  GameManifestRecord,
  GameManifestsRepository,
  StoredGameManifest,
} from './game-manifests.repository';
import { ADOPT_ACTOR } from './game-manifests.adopt';
import type { QaLocation } from './game-manifests.qa';
import type {
  GameManifest,
  GameManifestCheck,
  GameManifestPackKind,
  GameManifestState,
  GameManifestSummary,
  ManifestActor,
  ManifestStateChange,
  ManifestStateMove,
} from './game-manifests.types';
import { manifestNameSchema, type CreateGameManifestInput, type UpdateGameManifestInput } from './game-manifests.validation';
import { newestOf, newestReadyOf, slotsOf, summarizeGameManifest, viewGameManifest, type Slots } from './game-manifests.view';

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
  /** A content item (pack version) by id, whatever its kind and language. */
  findItem: (id: string) => Promise<ContentItemRecord | undefined>;
  /**
   * The asset checks of several games in one language, in the given order, reading the language's library once (the
   * language assets' batch check; `include=checks`). Default: none.
   */
  checkApps?: (apps: readonly LanguageApp[], langCode: string) => Promise<GameManifestCheck[]>;
  /** #122: where promote writes a manifest's file for QA builds. Default: none (nothing is written). */
  qa?: QaLocation;
  /**
   * #122: told of each promote, move back and Publish to Production after the change is stored, and of each promote or
   * move back of an existing manifest that is refused (a bearer token's too, #172) or fails: the port the audit log
   * (#63) takes. Awaited; its failure reaches the caller (a stored change stays stored), except a refused token's.
   */
  onStateChange?: (change: ManifestStateChange) => Promise<void> | void;
  /** Where a QA index that could not be rewritten, and a refused token that could not be recorded, are reported. */
  logger?: Pick<Logger, 'warn'>;
  now?: () => Date;
  newId?: () => string;
}

export interface GameManifestsService {
  /** Every manifest, or those of one language, purpose and/or state, in list order, as summaries. */
  list: (filter: GameManifestFilter) => Promise<GameManifestSummary[]>;
  get: (id: string, options?: ReadOptions) => Promise<GameManifest>;
  /** The language manifest of a language (made empty, by `system`, when the language has none: T047). */
  getLanguage: (code: string, options?: ReadOptions) => Promise<GameManifest>;
  create: (input: CreateGameManifestInput, by: string) => Promise<GameManifest>;
  /** A new language's empty language manifest, by `system`, named after the language; an existing one is kept. */
  createLanguageManifest: (code: string) => Promise<GameManifest>;
  update: (id: string, input: UpdateGameManifestInput, by: string) => Promise<GameManifest>;
  remove: (id: string, expectedVersion: number | undefined) => Promise<void>;
  /** Adds a game at the end, on, pinned to the newest ready version of each part. */
  addEntry: (id: string, appKey: string, expectedVersion: number | undefined, by: string) => Promise<GameManifest>;
  /** Switches a game on or off and/or sets its title (empty or null = the default). */
  changeEntry: (id: string, appKey: string, change: EntryChange, expectedVersion: number | undefined, by: string) => Promise<GameManifest>;
  removeEntry: (id: string, appKey: string, expectedVersion: number | undefined, by: string) => Promise<GameManifest>;
  /** Moves one part's pin of a game to another existing, ready version of the same part. */
  pin: (
    id: string,
    appKey: string,
    kind: GameManifestPackKind,
    itemId: string,
    expectedVersion: number | undefined,
    by: string,
  ) => Promise<GameManifest>;
  /**
   * #122: Development to QA. Refused (409 `CROSS_CHECK_FAILED`) while a game that would ship fails its asset check or
   * the check cannot run; 422 `NOTHING_TO_PROMOTE` when no game would ship; 409 `MANIFEST_NOT_IN_DEVELOPMENT`. Writes
   * the QA file before storing the state, then rewrites the QA index. The version does not change.
   */
  promote: (id: string, expectedVersion: number | undefined, by: ManifestActor) => Promise<GameManifest>;
  /**
   * #122: QA back to Development ("move back"): stores the state, then removes the QA file (a failure is logged) and
   * rewrites the index; 409 `MANIFEST_NOT_IN_QA`.
   */
  demote: (id: string, expectedVersion: number | undefined, by: ManifestActor) => Promise<GameManifest>;
  /**
   * #172: a bearer token was refused on promote or move back (session only): tells the port of a refused move, reason
   * `TOKEN_NOT_ALLOWED`, `by` the token's owner. An unknown manifest is not told. Never throws: a failure is logged.
   */
  tokenRefused: (action: ManifestStateMove['action'], id: string, by: ManifestActor) => Promise<void>;
  /**
   * #122: a recorded Publish wrote these manifests' language files, each at the version given: a manifest still in QA
   * at that version moves to Production, its QA file removed (a failure is logged), the QA index rewritten, one
   * `publish` change each. One moved back, or changed and promoted again, while the Publish ran keeps its state (logged):
   * what it is now never passed through this Publish. Manifests in Production, and deleted ones, are passed over.
   */
  markPublished: (manifests: readonly { manifestId: string; version: number }[], by: string) => Promise<void>;
  /** Puts the games in this order; it must name every game of the manifest exactly once. */
  order: (id: string, appKeys: readonly string[], expectedVersion: number | undefined, by: string) => Promise<GameManifest>;
  /**
   * The Apps tab's and the `language_apps_*` tools' write (T022): a locked change of a language's language manifest
   * (made when the language has none, T047), with no version check. `edit` gets the games in position order and a
   * maker of a new game's entry, and returns the new list (positions are renumbered). Unchanged → no new version.
   * Answers the games after the change, in position order.
   */
  changeLanguageEntries: (code: string, by: string, edit: LanguageEntriesEdit) => Promise<ManifestEntryPins[]>;
  /**
   * The manifest Publish writes each of these languages' file from (T018), for those that have one: today the language
   * manifest. The seam for #122, which chooses by state here and nowhere else. Two reads for any number of languages.
   */
  publishedManifests: (langCodes: readonly string[]) => Promise<PublishedManifest[]>;
  /**
   * #121 (Q6): the manifests (any purpose) that pin each of these content items, by language then name; only pinned
   * items are in the map. Two reads for any number of items.
   */
  pinnedBy: (itemIds: readonly string[]) => Promise<Map<string, { id: string; name: string; langCode: string }[]>>;
}

/**
 * A change of a language manifest's games (T022). `newEntry(appKey)` makes a game's entry as the change-over pins it:
 * each part's newest ready version, else its newest (which then shows its problem), none for a part with no version;
 * undefined when the game has no language pack in the language.
 */
export type LanguageEntriesEdit = (
  entries: readonly ManifestEntryPins[],
  newEntry: (appKey: string) => ManifestEntryPins | undefined,
) => ManifestEntryPins[];

export interface ReadOptions {
  /** Adds each game's asset check (it informs only: a check that fails is `check-failed`). */
  checks?: boolean;
  /** Checks only the first this many games (in position order); the others carry no check. Default: every game. */
  checkLimit?: number;
}

export interface EntryChange {
  enabled?: boolean | undefined;
  title?: string | null | undefined;
}

/** At most this many games in a manifest (the Apps tab's limit). */
export const MAX_ENTRIES = 500;

/** A title as stored: trimmed; empty or whitespace only is the default title (null). */
const normaliseTitle = (title: string | null): string | null => {
  const trimmed = title?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
};

/** The fields of a game that a change can move; two lists that agree on them are the same list. */
const sameEntries = (a: readonly GameManifestEntryRecord[], b: readonly GameManifestEntryRecord[]): boolean =>
  a.length === b.length &&
  a.every((entry, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      entry.appKey === other.appKey &&
      entry.position === other.position &&
      entry.engineItemId === other.engineItemId &&
      entry.coreItemId === other.coreItemId &&
      entry.langItemId === other.langItemId &&
      entry.title === other.title &&
      entry.enabled === other.enabled
    );
  });

const entryNotFound = (appKey: string): NotFoundError => new NotFoundError(`The manifest has no game "${appKey}"`);

/**
 * The newest ready version of one part of a game, for adding it: 422 `NO_LANGUAGE_PACK`, `NO_ENGINE_PACK` or
 * `NO_BOOK_PACK` when the part has no version, `PACK_NOT_READY` when none of its versions is stored yet.
 */
const readyPart = (
  slots: Slots,
  kind: GameManifestPackKind,
  engineSlug: string,
  bookSlug: string,
  key: string,
  langCode: string,
): ContentItemRecord => {
  const ready = newestReadyOf(slots, kind, engineSlug, bookSlug);
  if (ready) return ready;
  const what = kind === 'lang' ? `a language pack in "${langCode}"` : kind === 'engine' ? 'a game (engine) pack' : 'a book pack';
  if (slots.versions(kind, engineSlug, bookSlug).length > 0) {
    throw new UnprocessableEntityError('PACK_NOT_READY', `"${key}" has ${what}, but none of its versions is stored yet; try again once its upload finished`);
  }
  const message = `"${key}" has no ${what.replace(/^an? /u, '')}; upload one first`;
  if (kind === 'lang') throw new UnprocessableEntityError('NO_LANGUAGE_PACK', message);
  if (kind === 'engine') throw new UnprocessableEntityError('NO_ENGINE_PACK', message);
  throw new UnprocessableEntityError('NO_BOOK_PACK', message);
};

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

/**
 * 409 `MANIFEST_IN_QA` for any change of a manifest in QA (#122): QA holds exactly what was promoted and checked, and
 * its QA file never goes stale. Move it back to Development first.
 */
export function assertEditable({ manifest }: StoredGameManifest): void {
  if (manifest.state !== 'qa') return;
  throw new CodedConflictError('MANIFEST_IN_QA', 'This manifest is in QA and cannot be changed: move it back to development first', { state: manifest.state });
}

/** 409 `MANIFEST_NOT_IN_DEVELOPMENT` (`details.state`) unless the manifest is in Development: only it is promoted. */
const assertInDevelopment = ({ manifest }: StoredGameManifest): void => {
  if (manifest.state === 'development') return;
  throw new CodedConflictError('MANIFEST_NOT_IN_DEVELOPMENT', `Only a manifest in development can be promoted; this one is in ${manifest.state}`, { state: manifest.state });
};

/** 409 `MANIFEST_NOT_IN_QA` (`details.state`) unless the manifest is in QA: only it is moved back. */
const assertInQa = ({ manifest }: StoredGameManifest): void => {
  if (manifest.state === 'qa') return;
  throw new CodedConflictError('MANIFEST_NOT_IN_QA', `Only a manifest in qa can be moved back; this one is in ${manifest.state}`, { state: manifest.state });
};

/** Check results that keep a game from QA (#122): a needed library asset is missing, or the check could not run. */
const FAILING_CHECKS: ReadonlySet<GameManifestCheck['status']> = new Set(['blocking', 'check-failed']);

/** The manifests' rules (#121): versions, who and when, the one language manifest per language. */
export function createGameManifestsService({
  repository,
  language,
  slots,
  findItem,
  checkApps,
  qa,
  onStateChange,
  logger,
  now = () => new Date(),
  newId = randomUUID,
}: GameManifestsDeps): GameManifestsService {
  /** The QA index after a stored state change; a failure is logged (the change stands, the next one rewrites it). */
  const refreshQaIndex = async (): Promise<void> => {
    if (qa === undefined) return;
    try {
      await qa.refreshIndex();
    } catch (error: unknown) {
      logger?.warn('the QA index could not be rewritten', { error: error instanceof Error ? error.message : String(error) });
    }
  };

  const fieldsOf = ({ manifest }: Pick<StoredGameManifest, 'manifest'>, from: GameManifestState, to: GameManifestState, at: Date) => ({
    manifestId: manifest.id,
    langCode: manifest.langCode,
    purpose: manifest.purpose,
    version: manifest.version,
    from,
    to,
    at,
  });

  const told = async (change: ManifestStateChange): Promise<void> => {
    await onStateChange?.(change);
  };

  /**
   * Runs a promote or move back and tells the port of a refusal or failure of a manifest that exists (`seen` holds the
   * manifest as last read), with the code and message the caller gets; an unexpected error's own text is never told.
   */
  const reported = async (
    action: ManifestStateMove['action'],
    to: GameManifestState,
    actor: ManifestActor,
    at: Date,
    seen: { stored?: StoredGameManifest },
    go: () => Promise<StoredGameManifest>,
  ): Promise<StoredGameManifest> => {
    try {
      return await go();
    } catch (error: unknown) {
      if (seen.stored !== undefined) {
        const known = error instanceof AppError;
        await told({
          ...fieldsOf(seen.stored, seen.stored.manifest.state, to, at),
          action,
          outcome: known && error.status < 500 ? 'refused' : 'failed',
          actor,
          reason: known ? { code: error.code, message: error.message } : { code: 'INTERNAL_ERROR', message: 'Internal server error' },
        });
      }
      throw error;
    }
  };

  const view = async (stored: StoredGameManifest, options: ReadOptions = {}): Promise<GameManifest> => {
    const { langCode } = stored.manifest;
    const inputs = await slots([langCode]);
    const shown = viewGameManifest(stored, inputs);
    if (!options.checks || checkApps === undefined) return shown;
    // The same apps the view shows (one per entry, in position order), checked in one call: one library read.
    const apps = assembleManifestApps(inputs, langCode, [...stored.entries].sort((a, b) => a.position - b.position)).apps.slice(0, options.checkLimit);
    let checked: GameManifestCheck[];
    try {
      checked = await checkApps(apps, langCode);
    } catch (error: unknown) {
      const failed: GameManifestCheck = { status: 'check-failed', message: error instanceof Error ? error.message : String(error) };
      checked = apps.map(() => failed);
    }
    return {
      ...shown,
      entries: shown.entries.map((entry, index) =>
        index < apps.length ? { ...entry, check: checked[index] ?? { status: 'check-failed', message: null } } : entry,
      ),
    };
  };

  /**
   * A locked change of the games: `edit` returns the new list (positions are renumbered 1…n here). Changed games are
   * stamped with who and when; an unchanged list makes no new version.
   */
  const writeEntries = async (
    id: string,
    expectedVersion: number | undefined,
    by: string,
    edit: (current: StoredGameManifest) => GameManifestEntryRecord[],
  ): Promise<StoredGameManifest> => {
    const stored = await repository.write(id, (current) => {
      assertEditable(current);
      assertVersion(current, expectedVersion);
      const at = now();
      const before = new Map(current.entries.map((entry) => [entry.appKey, entry]));
      const next = edit(current).map((entry, index) => ({ ...entry, position: index + 1 }));
      if (sameEntries(current.entries, next)) return Promise.resolve(undefined);
      return Promise.resolve({
        manifest: { ...current.manifest, version: current.manifest.version + 1, updatedAt: at, updatedBy: by },
        entries: next.map((entry) => {
          const old = before.get(entry.appKey);
          return old !== undefined && sameEntries([old], [entry]) ? entry : { ...entry, updatedAt: at, updatedBy: by };
        }),
      });
    });
    if (!stored) throw notFound(id);
    return stored;
  };

  const changeEntries = async (
    id: string,
    expectedVersion: number | undefined,
    by: string,
    edit: (current: StoredGameManifest) => GameManifestEntryRecord[],
  ): Promise<GameManifest> => view(await writeEntries(id, expectedVersion, by, edit));

  /**
   * The language manifest of an existing language; a language that has none (its create failed to make it) gets its
   * empty one now, by `system`, so recovery does not wait for the next start (T047).
   */
  const languageManifest = async (target: ManifestLanguage): Promise<GameManifestRecord> => {
    const existing = await repository.findLanguageManifest(target.code);
    if (existing) return existing;
    const at = now();
    const created = await repository.insert({
      manifest: {
        id: newId(),
        purpose: 'language',
        // #122: a new manifest starts in Development; it is published once promoted to QA and published.
        state: 'development',
        langCode: target.code,
        name: target.displayName,
        description: '',
        version: 1,
        createdAt: at,
        createdBy: ADOPT_ACTOR,
        updatedAt: at,
        updatedBy: ADOPT_ACTOR,
      },
      entries: [],
    });
    if (created === 'id-taken') throw new Error('Creating a language manifest failed: the id is taken');
    if (created !== 'language-taken') return created.manifest;
    // Made meanwhile (the start-up step or a second create): that one is the language's.
    const made = await repository.findLanguageManifest(target.code);
    if (!made) throw new Error(`The language manifest of "${target.code}" was made and is gone`);
    return made;
  };

  const requireLanguage = async (code: string): Promise<ManifestLanguage> => {
    const target = await language(code);
    if (!target) throw new NotFoundError(`Language "${code}" not found`);
    return target;
  };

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
      assertEditable(current);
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

    get: async (id, options) => view(await load(id), options),

    getLanguage: async (code, options) => {
      const manifest = await languageManifest(await requireLanguage(code));
      return view({ manifest, entries: await repository.findEntries([manifest.id]) }, options);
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
          state: 'development',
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

    createLanguageManifest: async (code) => {
      const manifest = await languageManifest(await requireLanguage(code));
      return view({ manifest, entries: await repository.findEntries([manifest.id]) });
    },

    update: (id, input, by) =>
      change(id, input.expectedVersion, by, () => ({
        ...(input.name === undefined ? {} : { name: manifestNameSchema.parse(input.name) }),
        ...(input.description === undefined ? {} : { description: input.description }),
      })),

    addEntry: async (id, key, expectedVersion, by) => {
      const manifest = await repository.findById(id);
      if (!manifest) throw notFound(id);
      const versions = slotsOf(await slots([manifest.langCode]), manifest.langCode);
      return changeEntries(id, expectedVersion, by, (current) => {
        if (current.entries.some((entry) => entry.appKey === key)) {
          throw new CodedConflictError('ENTRY_EXISTS', `The manifest already lists "${key}"`);
        }
        if (current.entries.length >= MAX_ENTRIES) {
          throw new CodedConflictError('MANIFEST_FULL', `A manifest holds at most ${String(MAX_ENTRIES)} games`);
        }
        const [engineSlug = '', bookSlug = ''] = key.split(':');
        const lang = readyPart(versions, 'lang', engineSlug, bookSlug, key, manifest.langCode);
        const engine = readyPart(versions, 'engine', engineSlug, bookSlug, key, manifest.langCode);
        const core = bookSlug === '' ? undefined : readyPart(versions, 'core', engineSlug, bookSlug, key, manifest.langCode);
        return [
          ...current.entries,
          {
            manifestId: id,
            appKey: key,
            engineSlug,
            bookSlug,
            position: current.entries.length + 1,
            engineItemId: engine.id,
            coreItemId: core?.id ?? null,
            langItemId: lang.id,
            title: null,
            enabled: true,
            updatedAt: now(),
            updatedBy: by,
          },
        ];
      });
    },

    changeEntry: (id, key, entryChange, expectedVersion, by) =>
      changeEntries(id, expectedVersion, by, (current) => {
        if (!current.entries.some((entry) => entry.appKey === key)) throw entryNotFound(key);
        return current.entries.map((entry) =>
          entry.appKey === key
            ? {
                ...entry,
                ...(entryChange.enabled === undefined ? {} : { enabled: entryChange.enabled }),
                ...(entryChange.title === undefined ? {} : { title: normaliseTitle(entryChange.title) }),
              }
            : entry,
        );
      }),

    removeEntry: (id, key, expectedVersion, by) =>
      changeEntries(id, expectedVersion, by, (current) => {
        if (!current.entries.some((entry) => entry.appKey === key)) throw entryNotFound(key);
        return current.entries.filter((entry) => entry.appKey !== key);
      }),

    pin: async (id, key, kind, itemId, expectedVersion, by) => {
      const [stored, item] = await Promise.all([load(id), findItem(itemId)]);
      const target = stored.entries.find((entry) => entry.appKey === key);
      if (!target) throw entryNotFound(key);
      if (kind === 'core' && target.bookSlug === '') throw new BadRequestError(`"${key}" is a two-part game: it has no book to pin`);
      if (!item) throw new UnprocessableEntityError('UNKNOWN_VERSION', `There is no version "${itemId}"`);
      const fits =
        item.kind === kind &&
        item.engineSlug === target.engineSlug &&
        (kind === 'engine' || item.bookSlug === target.bookSlug) &&
        (kind !== 'lang' || item.langCode === stored.manifest.langCode);
      if (!fits) {
        throw new UnprocessableEntityError('PIN_WRONG_SLOT', `"${itemId}" is not a version of the ${kind} part of "${key}" in "${stored.manifest.langCode}"`);
      }
      if (item.packBytes === null) {
        throw new UnprocessableEntityError('PACK_NOT_READY', `Version ${String(item.version)} is not stored yet; pin it once its upload finished`);
      }
      const field = kind === 'engine' ? 'engineItemId' : kind === 'core' ? 'coreItemId' : 'langItemId';
      return changeEntries(id, expectedVersion, by, (current) => {
        if (!current.entries.some((entry) => entry.appKey === key)) throw entryNotFound(key);
        return current.entries.map((entry) => (entry.appKey === key ? { ...entry, [field]: item.id } : entry));
      });
    },

    order: (id, appKeys, expectedVersion, by) =>
      changeEntries(id, expectedVersion, by, (current) => {
        const byKey = new Map(current.entries.map((entry) => [entry.appKey, entry]));
        const named = new Set(appKeys);
        if (named.size !== appKeys.length || appKeys.length !== current.entries.length || appKeys.some((key) => !byKey.has(key))) {
          throw new BadRequestError('The order must name every game of the manifest exactly once');
        }
        return appKeys.flatMap((key) => byKey.get(key) ?? []);
      }),

    changeLanguageEntries: async (code, by, edit) => {
      const manifest = await languageManifest(await requireLanguage(code));
      const versions = slotsOf(await slots([code]), code);
      const pick = (kind: GameManifestPackKind, engineSlug: string, bookSlug: string): string | null =>
        (newestReadyOf(versions, kind, engineSlug, bookSlug) ?? newestOf(versions, kind, engineSlug, bookSlug))?.id ?? null;
      const newEntry = (key: string): ManifestEntryPins | undefined => {
        const [engineSlug = '', bookSlug = ''] = key.split(':');
        const langItemId = pick('lang', engineSlug, bookSlug);
        if (langItemId === null) return undefined;
        return {
          appKey: key,
          engineSlug,
          bookSlug,
          position: Number.MAX_SAFE_INTEGER,
          engineItemId: pick('engine', engineSlug, bookSlug),
          coreItemId: bookSlug === '' ? null : pick('core', engineSlug, bookSlug),
          langItemId,
          title: null,
          enabled: true,
        };
      };
      const changed = await writeEntries(manifest.id, undefined, by, (current) => {
        const before = new Map(current.entries.map((entry) => [entry.appKey, entry]));
        const sorted = [...current.entries].sort((a, b) => a.position - b.position);
        return edit(sorted, newEntry).map((pins) => {
          const old = before.get(pins.appKey);
          return {
            ...pins,
            title: normaliseTitle(pins.title),
            manifestId: manifest.id,
            updatedAt: old?.updatedAt ?? now(),
            updatedBy: old?.updatedBy ?? by,
          };
        });
      });
      return [...changed.entries].sort((a, b) => a.position - b.position).map(({ appKey, engineSlug, bookSlug, position, engineItemId, coreItemId, langItemId, title, enabled }) => ({
        appKey,
        engineSlug,
        bookSlug,
        position,
        engineItemId,
        coreItemId,
        langItemId,
        title,
        enabled,
      }));
    },

    pinnedBy: async (itemIds) => {
      const wanted = new Set(itemIds);
      const pinned = new Map<string, { id: string; name: string; langCode: string }[]>();
      if (wanted.size === 0) return pinned;
      // findAll answers by language, then purpose, then name: each list keeps that order.
      const manifests = await repository.findAll();
      const entries = await repository.findEntries(manifests.map((manifest) => manifest.id));
      const pinsOf = new Map<string, Set<string>>();
      for (const entry of entries) {
        for (const itemId of [entry.engineItemId, entry.coreItemId, entry.langItemId]) {
          if (itemId === null || !wanted.has(itemId)) continue;
          pinsOf.set(entry.manifestId, (pinsOf.get(entry.manifestId) ?? new Set()).add(itemId));
        }
      }
      for (const manifest of manifests) {
        for (const itemId of pinsOf.get(manifest.id) ?? []) {
          pinned.set(itemId, [...(pinned.get(itemId) ?? []), { id: manifest.id, name: manifest.name, langCode: manifest.langCode }]);
        }
      }
      return pinned;
    },

    publishedManifests: async (langCodes) => {
      const wanted = new Set(langCodes);
      const manifests = (await repository.findAll({ purpose: 'language' })).filter((manifest) => wanted.has(manifest.langCode));
      if (manifests.length === 0) return [];
      const entries = await repository.findEntries(manifests.map((manifest) => manifest.id));
      return manifests.map((manifest) => ({
        langCode: manifest.langCode,
        id: manifest.id,
        version: manifest.version,
        state: manifest.state,
        entries: entries.filter((entry) => entry.manifestId === manifest.id),
      }));
    },

    promote: async (id, expectedVersion, actor) => {
      const at = now();
      const seen: { stored?: StoredGameManifest } = {};
      const stored = await reported('promote', 'qa', actor, at, seen, async () => {
        const before = await load(id);
        seen.stored = before;
        assertInDevelopment(before);
        assertVersion(before, expectedVersion);
        // The cross-check (R-28 revised): every game that would ship must pass its asset check.
        const checked = await view(before, { checks: true });
        const failing = checked.entries.filter((entry) => entry.visible && entry.check !== undefined && FAILING_CHECKS.has(entry.check.status));
        if (failing.length > 0) {
          throw new CodedConflictError(
            'CROSS_CHECK_FAILED',
            `${String(failing.length)} game(s) that would ship do not pass their asset check; fix the library or switch them off, then promote again`,
            { games: failing.map((entry) => ({ appKey: entry.appKey, status: entry.check?.status, message: entry.check?.message ?? null })) },
          );
        }
        if (checked.visibleCount === 0) {
          throw new UnprocessableEntityError('NOTHING_TO_PROMOTE', 'No game of this manifest would ship (each is off or has a problem): a QA build would have nothing to load');
        }
        const written = await repository.write(id, async (current) => {
          seen.stored = current;
          assertInDevelopment(current);
          // Changed since it was checked: the check no longer speaks for it.
          assertVersion(current, before.manifest.version);
          await qa?.write(current);
          return { manifest: { ...current.manifest, state: 'qa' }, entries: current.entries };
        });
        if (!written) throw notFound(id);
        return written;
      });
      await refreshQaIndex();
      await told({ ...fieldsOf(stored, 'development', 'qa', at), action: 'promote', outcome: 'succeeded', actor, reason: null });
      return view(stored);
    },

    demote: async (id, expectedVersion, actor) => {
      const at = now();
      const seen: { stored?: StoredGameManifest } = {};
      const stored = await reported('move-back', 'development', actor, at, seen, async () => {
        const written = await repository.write(id, (current) => {
          seen.stored = current;
          assertInQa(current);
          assertVersion(current, expectedVersion);
          return Promise.resolve({ manifest: { ...current.manifest, state: 'development' as const }, entries: current.entries });
        });
        if (!written) throw notFound(id);
        return written;
      });
      // The file goes once the state is stored (review L2): a commit that fails leaves the manifest in QA with its file.
      // A file that cannot be removed is logged; the index rewritten next no longer lists it, and a promote replaces it.
      if (qa !== undefined) {
        try {
          await qa.remove(id);
        } catch (error: unknown) {
          logger?.warn('a moved back manifest could not be removed from the QA location', { manifestId: id, error: error instanceof Error ? error.message : String(error) });
        }
      }
      await refreshQaIndex();
      await told({ ...fieldsOf(stored, 'qa', 'development', at), action: 'move-back', outcome: 'succeeded', actor, reason: null });
      return view(stored);
    },

    tokenRefused: async (action, id, actor) => {
      try {
        const at = now();
        const manifest = await repository.findById(id);
        if (manifest === undefined) return;
        await told({
          ...fieldsOf({ manifest }, manifest.state, action === 'promote' ? 'qa' : 'development', at),
          action,
          outcome: 'refused',
          actor,
          reason: { code: 'TOKEN_NOT_ALLOWED', message: SESSION_ONLY_MESSAGE },
        });
      } catch (error: unknown) {
        logger?.warn('a token refused on a manifest could not be recorded', { action, manifestId: id, ...errorFields(error, false) });
      }
    },

    markPublished: async (manifests, by) => {
      const at = now();
      const moved: { stored: StoredGameManifest; from: GameManifestState }[] = [];
      for (const { manifestId, version } of manifests) {
        // The state and version it had under the lock (set by `apply`).
        const seen: { from: GameManifestState; version: number } = { from: 'production', version };
        const stored = await repository.write(manifestId, (current) => {
          seen.from = current.manifest.state;
          seen.version = current.manifest.version;
          if (seen.from !== 'qa' || seen.version !== version) return Promise.resolve(undefined);
          return Promise.resolve({ manifest: { ...current.manifest, state: 'production' as const }, entries: current.entries });
        });
        const { from } = seen;
        if (stored === undefined || from === 'production') continue;
        if (from !== 'qa' || seen.version !== version) {
          logger?.warn('a published manifest changed since Publish read it: its state is kept', { manifestId, published: version, version: seen.version, state: from });
          continue;
        }
        moved.push({ stored, from });
        if (qa !== undefined) {
          try {
            await qa.remove(manifestId);
          } catch (error: unknown) {
            logger?.warn('a published manifest could not be removed from the QA location', {
              manifestId,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }
      }
      if (moved.length === 0) return;
      await refreshQaIndex();
      for (const { stored, from } of moved) {
        await told({ ...fieldsOf(stored, from, 'production', at), action: 'publish', outcome: 'succeeded', actor: { email: by }, reason: null });
      }
    },

    remove: async (id, expectedVersion) => {
      const removed = await repository.remove(id, (current, groups) => {
        if (current.manifest.purpose === 'language') {
          throw new CodedConflictError('LANGUAGE_MANIFEST', 'A language manifest cannot be deleted: a language always has its one language manifest');
        }
        assertEditable(current);
        assertVersion(current, expectedVersion);
        if (groups.length > 0) {
          const codes = groups.map(({ code }) => `"${code}"`).join(', ');
          throw new CodedConflictError(
            'MANIFEST_IN_GROUPS',
            `The manifest is given to ${groups.length === 1 ? 'the group' : 'the groups'} ${codes}. Take it away there first; if a group is closed, reopen it, take the manifest away and close it again`,
            { groups },
          );
        }
      });
      if (!removed) throw notFound(id);
    },
  };
}
