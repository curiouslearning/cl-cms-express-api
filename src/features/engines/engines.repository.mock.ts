import { enginesFixtures, type EnginesSeed } from './engines.fixtures';
import type { EnginesRepository } from './engines.repository';

const bySlug = (a: { slug: string }, b: { slug: string }): number => a.slug.localeCompare(b.slug);

/** In-memory engines repository over a private copy of the seed. */
export function createMockEnginesRepository(seed: EnginesSeed = enginesFixtures()): EnginesRepository {
  const data = structuredClone(seed);

  return {
    findAll: () => Promise.resolve(structuredClone(data.engines).sort(bySlug)),

    findBySlug: (slug) => Promise.resolve(structuredClone(data.engines.find((e) => e.slug === slug))),

    upsertEngine: (row) => {
      data.engines = [...data.engines.filter((e) => e.slug !== row.slug), structuredClone(row)];
      return Promise.resolve(structuredClone(row));
    },

    upsertCore: (row) => {
      data.cores = [...data.cores.filter((c) => !(c.engineSlug === row.engineSlug && c.slug === row.slug)), structuredClone(row)];
      return Promise.resolve(structuredClone(row));
    },

    updateOrientation: (slug, orientation) => {
      const engine = data.engines.find((e) => e.slug === slug);
      if (engine) engine.orientation = orientation;
      return Promise.resolve(structuredClone(engine));
    },

    findCores: (engineSlug) =>
      Promise.resolve(
        structuredClone(
          data.cores.filter((c) => engineSlug === undefined || c.engineSlug === engineSlug),
        ).sort(bySlug),
      ),

    findEngineSlugReservations: () => Promise.resolve(structuredClone(data.engineSlugs).sort(bySlug)),

    reserveEngineSlug: (row) => {
      if (data.engineSlugs.some((r) => r.slug === row.slug)) return Promise.resolve(undefined);
      data.engineSlugs.push(structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },

    findCoreSlugReservations: (engineSlug) =>
      Promise.resolve(
        structuredClone(data.coreSlugs.filter((r) => engineSlug === undefined || r.engineSlug === engineSlug)).sort(
          (a, b) => a.engineSlug.localeCompare(b.engineSlug) || bySlug(a, b),
        ),
      ),

    reserveCoreSlug: (row) => {
      if (data.coreSlugs.some((r) => r.engineSlug === row.engineSlug && r.slug === row.slug)) {
        return Promise.resolve(undefined);
      }
      data.coreSlugs.push(structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
  };
}
