import type { AppEngineSettings, AppIcon, AppProblem } from '@/features/language-apps';

/** What a manifest is for (#121 Q5): one `language` manifest per language drives Publish; the others are not published. */
export const GAME_MANIFEST_PURPOSES = ['language', 'study', 'pilot', 'other'] as const;
export type GameManifestPurpose = (typeof GAME_MANIFEST_PURPOSES)[number];

/**
 * Where a manifest is (#122): `development` (new, being worked on), `qa` (promoted: frozen, in the QA location),
 * `production` (published, or there before #122). Production is reached only through Publish.
 */
export const GAME_MANIFEST_STATES = ['development', 'qa', 'production'] as const;
export type GameManifestState = (typeof GAME_MANIFEST_STATES)[number];

/**
 * A manifest moved from one state to another (#122): what the audit log (#63) will record. `promote` (Development to
 * QA), `move-back` (QA to Development), `publish` (a Publish wrote it: QA to Production).
 */
export interface ManifestStateChange {
  manifestId: string;
  langCode: string;
  purpose: GameManifestPurpose;
  /** The manifest's version (a state change does not raise it). */
  version: number;
  from: GameManifestState;
  to: GameManifestState;
  action: 'promote' | 'move-back' | 'publish';
  /** An editor's email. */
  by: string;
  at: Date;
}

/** The parts of a game a manifest pins: the game (engine), the book (core) and the language pack. */
export type GameManifestPackKind = 'engine' | 'core' | 'lang';

/** One part of a game in a manifest: the pinned version, the newest version, and whether a newer one exists. */
export interface GameManifestPack {
  kind: GameManifestPackKind;
  /** Null when no version is pinned, or the pinned version no longer exists (the entry's problems say which). */
  pinned: { id: string; version: number; ready: boolean } | null;
  /** The newest version of the part (the one live-version rule), ready or not; null when the part has none. */
  newest: { id: string; version: number } | null;
  newerAvailable: boolean;
}

/** A requirements check of the game against the manifest's language library (`?include=checks`, T013). */
export interface GameManifestCheck {
  status: 'complete' | 'warnings' | 'blocking' | 'no-requirements' | 'check-failed';
  /** Why the check could not run; null otherwise. */
  message: string | null;
}

/** One game of a manifest (contracts/rest-api.md). */
export interface GameManifestEntry {
  appKey: string;
  appId: string;
  engine: string;
  book: string | null;
  position: number;
  title: string;
  defaultTitle: string;
  isDefaultTitle: boolean;
  enabled: boolean;
  packs: GameManifestPack[];
  icon: AppIcon | null;
  engineSettings: AppEngineSettings | null;
  problems: AppProblem[];
  /** On and no problems: what the next Publish would ship, once Publish reads manifests. */
  visible: boolean;
  check?: GameManifestCheck;
}

/** A game with a ready language pack in the manifest's language that is not in the manifest. */
export interface AvailableGame {
  appKey: string;
  engine: string;
  book: string | null;
  defaultTitle: string;
  /** The newest ready version of each part that has one: what "add" would pin. */
  newest: { kind: GameManifestPackKind; id: string; version: number }[];
}

export interface GameManifestSummary {
  id: string;
  purpose: GameManifestPurpose;
  /** #122: development, qa or production. */
  state: GameManifestState;
  langCode: string;
  name: string;
  description: string;
  version: number;
  entryCount: number;
  visibleCount: number;
  problemCount: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface GameManifest extends GameManifestSummary {
  /** Position order. */
  entries: GameManifestEntry[];
  available: AvailableGame[];
}
