import type { Orientation, PackKind, UserType } from '@/features/v2-format';

/** An app's state in one language (spec 029). On devices `off` and `removed` are the same: not published. */
export const APP_STATES = ['on', 'off', 'removed'] as const;
export type AppState = (typeof APP_STATES)[number];

/** One pack version, as problems name it. */
export interface PackRef {
  id: string;
  kind: PackKind;
  version: number;
}

/**
 * Why an app cannot be published. An open union: later tickets may add codes, and consumers show an unknown code
 * generically.
 */
export type AppProblem =
  | { code: 'missing-runtime'; missing: 'engine-pack' | 'engine-record' }
  | { code: 'invalid-engine-settings'; field: 'userType' | 'url'; reason: string }
  | { code: 'missing-book-pack'; bookSlug: string }
  | { code: 'missing-icon'; pack: PackRef }
  | { code: 'pack-not-ready'; pack: PackRef }
  /** #121: the manifest pins a version that no longer exists. */
  | { code: 'pinned-version-missing'; kind: PackKind; itemId: string };
export type AppProblemCode = AppProblem['code'];

/** A chosen pack: the v2 `V2Pack` fields plus `version`; `size` is null while the pack has no public files. */
export interface ChosenPack {
  kind: PackKind;
  id: string;
  version: number;
  size: number | null;
  /**
   * #121: the newest version of this pack's part (the one live-version rule, ready or not). In a list built from a
   * manifest the pack is the pinned version, and a newer upload shows here until someone moves the pin.
   */
  newest?: { id: string; version: number };
}

/** The content-store icon of the chosen language pack. */
export interface AppIcon {
  path: string;
  size: number;
  sha256: string;
}

export interface AppEngineSettings {
  orientation: Orientation;
  /** Null when the stored value is not child, parent or both (problem `invalid-engine-settings`). */
  userType: UserType | null;
  cacheable: boolean;
  urlTemplate: string;
  /** The template filled with the language and book; null when it cannot be (problem `invalid-engine-settings`). */
  url: string | null;
}

/** One app of a language (spec 029 FR-003). */
export interface LanguageApp {
  appKey: string;
  appId: string;
  engineSlug: string;
  bookSlug: string | null;
  state: AppState;
  title: string;
  defaultTitle: string;
  isDefaultTitle: boolean;
  order: number | null;
  /** Engine, core (book apps), language; only the slots that have a version. */
  packs: ChosenPack[];
  icon: AppIcon | null;
  /** Null only when the engine record is missing. */
  engine: AppEngineSettings | null;
  problems: AppProblem[];
  /** True when the v2 generator will publish the app: state `on` and no problems. */
  visible: boolean;
}

export interface LanguageAppList {
  langCode: string;
  apps: LanguageApp[];
  visibleCount: number;
  /**
   * #121: the language manifest the list was built from; null when the language has none (nothing is published).
   * #122: its state; a language whose manifest is in `development` is never published.
   */
  manifest?: { id: string; version: number; state: ManifestState } | null;
}

/**
 * One game of a manifest as the assembler reads it (#121): the game, its position, the content item each part pins
 * (null = no pin), its own title and whether it is on. The game-manifests feature's entry rows have this shape.
 */
export interface ManifestEntryPins {
  appKey: string;
  engineSlug: string;
  /** `''` for a two-part game. */
  bookSlug: string;
  position: number;
  engineItemId: string | null;
  coreItemId: string | null;
  langItemId: string;
  title: string | null;
  enabled: boolean;
}

/** A manifest's state (#122), as the game-manifests feature stores it. */
export type ManifestState = 'development' | 'qa' | 'production';

/** A language's published manifest as the builder reads it (#121): which manifest, at which version, and its games. */
export interface PublishedManifest {
  langCode: string;
  id: string;
  version: number;
  /** #122: Development is never published; QA and Production are. */
  state: ManifestState;
  entries: readonly ManifestEntryPins[];
}
