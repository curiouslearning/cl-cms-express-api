import type { Orientation } from './engines.types';

export interface EngineRecord {
  slug: string;
  title: string;
  urlTemplate: string;
  userType: string;
  hasCoreLevel: boolean;
  orientation: Orientation;
  createdAt: Date;
}

export interface CoreRecord {
  engineSlug: string;
  slug: string;
  title: string;
  createdAt: Date;
}

export interface SlugReservationRecord {
  slug: string;
  createdBy: string | null;
  createdAt: Date;
}

export interface CoreSlugReservationRecord extends SlugReservationRecord {
  engineSlug: string;
}

/**
 * Data-access port for engines, their cores and slug reservations.
 * Implementations: `engines.repository.mock.ts` (in-memory); real API/DB-backed ones plug in
 * through `src/shared/data/repositories.ts`.
 */
export interface EnginesRepository {
  findAll: () => Promise<EngineRecord[]>;
  findBySlug: (slug: string) => Promise<EngineRecord | undefined>;
  updateOrientation: (slug: string, orientation: Orientation) => Promise<EngineRecord | undefined>;
  findCores: (engineSlug?: string) => Promise<CoreRecord[]>;
  /** Creates or replaces an engine (an upload initializes or reconfigures it). */
  upsertEngine: (row: EngineRecord) => Promise<EngineRecord>;
  /** Creates or replaces a core (book) of an engine. */
  upsertCore: (row: CoreRecord) => Promise<CoreRecord>;

  findEngineSlugReservations: () => Promise<SlugReservationRecord[]>;
  /** Returns undefined when the slug is already reserved. */
  reserveEngineSlug: (row: SlugReservationRecord) => Promise<SlugReservationRecord | undefined>;
  /** Every engine's reservations, or one engine's. */
  findCoreSlugReservations: (engineSlug?: string) => Promise<CoreSlugReservationRecord[]>;
  /** Returns undefined when the (engine, slug) pair is already reserved. */
  reserveCoreSlug: (row: CoreSlugReservationRecord) => Promise<CoreSlugReservationRecord | undefined>;
}
