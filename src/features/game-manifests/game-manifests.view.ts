import type { ContentItemRecord } from '@/features/content-items';
import { assembleManifestApps, pickLiveVersion, type LanguageAppsInputs } from '@/features/language-apps';
import { appKey } from '@/features/v2-format';
import { compareText } from '@/shared/data/collation';
import type { GameManifestEntryRecord, StoredGameManifest } from './game-manifests.repository';
import type {
  AvailableGame,
  GameManifest,
  GameManifestEntry,
  GameManifestPack,
  GameManifestPackKind,
  GameManifestSummary,
} from './game-manifests.types';

const isReady = (item: ContentItemRecord): boolean => item.packBytes !== null;

/** The versions of every part, by slot, in the manifest's language (lang packs of other languages are left out). */
export interface Slots {
  /** Every version of one part of a game: `engine` by engine, `core` by engine and book, `lang` by engine and book. */
  versions: (kind: GameManifestPackKind, engineSlug: string, bookSlug: string) => ContentItemRecord[];
  /** A content item of the manifest's language (or of no language), by id. */
  item: (id: string) => ContentItemRecord | undefined;
}

export function slotsOf(inputs: LanguageAppsInputs, langCode: string): Slots {
  const langPacks = inputs.langPacks.filter((item) => item.langCode === langCode);
  const all = [...inputs.enginePacks, ...inputs.corePacks, ...langPacks];
  const byId = new Map(all.map((item) => [item.id, item]));
  const bySlot = new Map<string, ContentItemRecord[]>();
  for (const item of all) {
    const key = `${item.kind}|${item.engineSlug}|${item.kind === 'engine' ? '' : item.bookSlug}`;
    bySlot.set(key, [...(bySlot.get(key) ?? []), item]);
  }
  return {
    versions: (kind, engineSlug, bookSlug) => bySlot.get(`${kind}|${engineSlug}|${kind === 'engine' ? '' : bookSlug}`) ?? [],
    item: (id) => byId.get(id),
  };
}

/** The newest version of a part (the one live-version rule, ready or not). */
export const newestOf = (slots: Slots, kind: GameManifestPackKind, engineSlug: string, bookSlug: string): ContentItemRecord | undefined =>
  pickLiveVersion(slots.versions(kind, engineSlug, bookSlug));

/** The newest ready version of a part: what adding a game pins. */
export const newestReadyOf = (slots: Slots, kind: GameManifestPackKind, engineSlug: string, bookSlug: string): ContentItemRecord | undefined =>
  pickLiveVersion(slots.versions(kind, engineSlug, bookSlug).filter(isReady));

/** The parts of a game: engine, core (book games only), lang. */
export const partsOf = (bookSlug: string): GameManifestPackKind[] => (bookSlug === '' ? ['engine', 'lang'] : ['engine', 'core', 'lang']);

const pinOf = (entry: GameManifestEntryRecord, kind: GameManifestPackKind): string | null =>
  kind === 'engine' ? entry.engineItemId : kind === 'core' ? entry.coreItemId : entry.langItemId;

const packOf = (slots: Slots, entry: GameManifestEntryRecord, kind: GameManifestPackKind): GameManifestPack => {
  const id = pinOf(entry, kind);
  const pinned = id === null ? undefined : slots.item(id);
  const newest = newestOf(slots, kind, entry.engineSlug, entry.bookSlug);
  // Newer: the newest version is another one, and the one rule prefers it to the pinned one.
  const newerAvailable = pinned !== undefined && newest !== undefined && newest.id !== pinned.id && pickLiveVersion([pinned, newest]) === newest;
  return {
    kind,
    pinned: pinned === undefined ? null : { id: pinned.id, version: pinned.version, ready: isReady(pinned) },
    newest: newest === undefined ? null : { id: newest.id, version: newest.version },
    newerAvailable,
  };
};

const defaultTitleOf = (inputs: LanguageAppsInputs, engineSlug: string, bookSlug: string): string =>
  bookSlug === ''
    ? (inputs.engines.find((engine) => engine.slug === engineSlug)?.title ?? engineSlug)
    : (inputs.cores.find((core) => core.engineSlug === engineSlug && core.slug === bookSlug)?.title ?? bookSlug);

/** Games with a ready language pack in the language that are not entries, by default title then app key. */
const availableOf = (inputs: LanguageAppsInputs, slots: Slots, langCode: string, taken: ReadonlySet<string>): AvailableGame[] => {
  const games = new Map<string, { engineSlug: string; bookSlug: string }>();
  for (const item of inputs.langPacks) {
    if (item.langCode !== langCode || !isReady(item)) continue;
    const key = appKey(item.engineSlug, item.bookSlug === '' ? null : item.bookSlug);
    if (!taken.has(key)) games.set(key, { engineSlug: item.engineSlug, bookSlug: item.bookSlug });
  }
  return [...games.entries()]
    .map(([key, { engineSlug, bookSlug }]) => ({
      appKey: key,
      engine: engineSlug,
      book: bookSlug === '' ? null : bookSlug,
      defaultTitle: defaultTitleOf(inputs, engineSlug, bookSlug),
      newest: partsOf(bookSlug).flatMap((kind) => {
        const item = newestReadyOf(slots, kind, engineSlug, bookSlug);
        return item === undefined ? [] : [{ kind, id: item.id, version: item.version }];
      }),
    }))
    .sort((a, b) => compareText(a.defaultTitle, b.defaultTitle) || (a.appKey < b.appKey ? -1 : a.appKey > b.appKey ? 1 : 0));
};

/** The games of a manifest as the API shows them, in position order. */
export function viewEntries(stored: StoredGameManifest, inputs: LanguageAppsInputs): GameManifestEntry[] {
  const { langCode } = stored.manifest;
  const slots = slotsOf(inputs, langCode);
  const entries = [...stored.entries].sort((a, b) => a.position - b.position);
  const apps = assembleManifestApps(inputs, langCode, entries).apps;
  return entries.flatMap((entry, index) => {
    const app = apps[index];
    if (app === undefined) return [];
    return [
      {
        appKey: entry.appKey,
        appId: app.appId,
        engine: entry.engineSlug,
        book: app.bookSlug,
        position: entry.position,
        title: app.title,
        defaultTitle: app.defaultTitle,
        isDefaultTitle: app.isDefaultTitle,
        enabled: entry.enabled,
        packs: partsOf(entry.bookSlug).map((kind) => packOf(slots, entry, kind)),
        icon: app.icon,
        engineSettings: app.engine,
        problems: app.problems,
        visible: app.visible,
      },
    ];
  });
}

const summaryFrom = (stored: StoredGameManifest, entries: readonly GameManifestEntry[]): GameManifestSummary => {
  const { manifest } = stored;
  return {
    id: manifest.id,
    purpose: manifest.purpose,
    state: manifest.state,
    langCode: manifest.langCode,
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
    entryCount: entries.length,
    visibleCount: entries.filter((entry) => entry.visible).length,
    // Games with at least one problem.
    problemCount: entries.filter((entry) => entry.problems.length > 0).length,
    createdAt: manifest.createdAt.toISOString(),
    createdBy: manifest.createdBy,
    updatedAt: manifest.updatedAt.toISOString(),
    updatedBy: manifest.updatedBy,
  };
};

/** A manifest's summary (the list's rows). Pure. */
export function summarizeGameManifest(stored: StoredGameManifest, inputs: LanguageAppsInputs): GameManifestSummary {
  return summaryFrom(stored, viewEntries(stored, inputs));
}

/** A manifest as the API answers it (contracts/rest-api.md): summary, games and the games available to add. Pure. */
export function viewGameManifest(stored: StoredGameManifest, inputs: LanguageAppsInputs): GameManifest {
  const entries = viewEntries(stored, inputs);
  const taken = new Set(stored.entries.map((entry) => entry.appKey));
  return {
    ...summaryFrom(stored, entries),
    entries,
    available: availableOf(inputs, slotsOf(inputs, stored.manifest.langCode), stored.manifest.langCode, taken),
  };
}
