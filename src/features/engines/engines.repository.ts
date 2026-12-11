import { compareText } from '@/shared/data/collation';
import type { coresTable, coreSlugsTable, enginesTable, engineSlugsTable } from './engines.schema';

// Stored records are the table rows (constitution II); `seq` is the Postgres insertion order, never exposed.
export type EngineRecord = typeof enginesTable.$inferSelect;
export type CoreRecord = Omit<typeof coresTable.$inferSelect, 'seq'>;
export type SlugReservationRecord = typeof engineSlugsTable.$inferSelect;
export type CoreSlugReservationRecord = typeof coreSlugsTable.$inferSelect;

/** The engine settings an editor may change in place (PATCH /api/engines/:slug). */
export type EnginePatch = Partial<Pick<EngineRecord, 'orientation' | 'cacheable'>>;

/** List order shared by every implementation: the root collation, never the host's locale (spec 068). */
export const bySlug = (a: { slug: string }, b: { slug: string }): number => compareText(a.slug, b.slug);
export const byEngineThenSlug = (a: CoreSlugReservationRecord, b: CoreSlugReservationRecord): number =>
  compareText(a.engineSlug, b.engineSlug) || bySlug(a, b);

/**
 * Data-access port for engines, their cores and slug reservations.
 * Implementations: `engines.repository.mock.ts` (in-memory) and `engines.repository.postgres.ts`, selected through
 * `src/shared/data/repositories.ts`. Both pass `__tests__/engines.repository.feature`.
 */
export interface EnginesRepository {
  /** By slug. */
  findAll: () => Promise<EngineRecord[]>;
  findBySlug: (slug: string) => Promise<EngineRecord | undefined>;
  /** Changes only the fields in the patch; an empty patch returns the engine unchanged; undefined when unknown. */
  update: (slug: string, patch: EnginePatch) => Promise<EngineRecord | undefined>;
  /** By slug; ties keep insertion order (a replaced core counts as inserted last). */
  findCores: (engineSlug?: string) => Promise<CoreRecord[]>;
  /** Creates or replaces an engine (an upload initializes or reconfigures it). */
  upsertEngine: (row: EngineRecord) => Promise<EngineRecord>;
  /** Creates or replaces a core (book) of an engine. */
  upsertCore: (row: CoreRecord) => Promise<CoreRecord>;

  /** By slug. */
  findEngineSlugReservations: () => Promise<SlugReservationRecord[]>;
  /** Returns undefined when the slug is already reserved. */
  reserveEngineSlug: (row: SlugReservationRecord) => Promise<SlugReservationRecord | undefined>;
  /** Every engine's reservations, or one engine's; by engine, then slug. */
  findCoreSlugReservations: (engineSlug?: string) => Promise<CoreSlugReservationRecord[]>;
  /** Returns undefined when the (engine, slug) pair is already reserved. */
  reserveCoreSlug: (row: CoreSlugReservationRecord) => Promise<CoreSlugReservationRecord | undefined>;
}
