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

/** Who promoted or moved back a manifest: the signed-in person's user id and email (#122, the audit log's actor). */
export interface ManifestActor {
  userId: string;
  email: string;
}

/** Why a promote or move back was refused or failed: the code and message the caller got, never more (#122). */
export interface ManifestStateReason {
  code: string;
  message: string;
}

interface ManifestStateChangeFields {
  manifestId: string;
  langCode: string;
  purpose: GameManifestPurpose;
  /** The manifest's version (a state change does not raise it). */
  version: number;
  /** The state it was in. */
  from: GameManifestState;
  /** The state asked for; on a refusal or failure the manifest is still in `from`. */
  to: GameManifestState;
  at: Date;
}

/**
 * A person's promote (Development to QA) or move back (QA to Development): told once it is stored (`succeeded`), and
 * when it is refused (a 4xx: `refused`) or fails (a 5xx or an unexpected error, `failed`, reason `INTERNAL_ERROR`)
 * for a manifest that exists. A bearer token refused on them is told as `refused` too, by its owner (#172). The audit
 * log (#63) records it as `promote` or `demote`.
 */
export interface ManifestStateMove extends ManifestStateChangeFields {
  action: 'promote' | 'move-back';
  outcome: 'succeeded' | 'refused' | 'failed';
  actor: ManifestActor;
  /** Null when it succeeded. */
  reason: ManifestStateReason | null;
}

/**
 * A recorded Publish wrote it: QA to Production, told once stored. Publish names its publisher by email only, and the
 * audit log records the Publish itself, so the wiring does not log this one again.
 */
export interface ManifestPublished extends ManifestStateChangeFields {
  action: 'publish';
  outcome: 'succeeded';
  actor: { email: string };
  reason: null;
}

/** A manifest moved, or was refused a move, from one state to another (#122): what the `onStateChange` port gets. */
export type ManifestStateChange = ManifestStateMove | ManifestPublished;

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
