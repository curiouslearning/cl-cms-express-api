export const ORIENTATIONS = ['portrait', 'landscape', 'auto'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

/** A game engine (shared runtime), e.g. "ftm" or "crwp". */
export interface Engine {
  slug: string;
  title: string;
  urlTemplate: string;
  userType: string;
  /** Three-tier engines (engine → core → lang) have a core level; two-tier engines do not. */
  hasCoreLevel: boolean;
  orientation: Orientation;
  /** Whether devices may cache this engine's packs (spec 029, default true). */
  cacheable: boolean;
  createdAt: string;
}

/** Optional mid-tier content (e.g. a book) of a three-tier engine. */
export interface Core {
  engineSlug: string;
  slug: string;
  title: string;
  createdAt: string;
}

/** An immutable engine identity, reserved before its first upload. */
export interface EngineSlugReservation {
  slug: string;
  createdBy: string | null;
  createdAt: string;
  /** True once an engine ZIP has been uploaded under this slug. */
  initialized: boolean;
  /** The engine once initialized; null before its first upload. */
  engine: Engine | null;
}

export interface CoreSlugReservation {
  engineSlug: string;
  slug: string;
  createdBy: string | null;
  createdAt: string;
}
