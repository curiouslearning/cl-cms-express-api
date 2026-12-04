import type { EngineAppSchema } from '@/features/apps';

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

/**
 * An engine's gameplay data schema (spec 040): the active schema version of the one schema app linked to the engine.
 * `app` is null when no app is linked; `schema` is null when there is no app or it has no schema version yet.
 */
export interface EngineGameplaySchema extends EngineAppSchema {
  engineSlug: string;
}

/** The port the apps feature answers (wired in src/app.ts): the linked app and its active version, or nulls. */
export type GameplaySchemaOf = (engineSlug: string) => Promise<EngineAppSchema>;
