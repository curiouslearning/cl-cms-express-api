import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type {
  CoreRecord,
  CoreSlugReservationRecord,
  EngineRecord,
  EnginesRepository,
  SlugReservationRecord,
} from './engines.repository';
import type { Core, CoreSlugReservation, Engine, EngineGameplaySchema, EngineSlugReservation, GameplaySchemaOf } from './engines.types';
import type {
  ReserveCoreSlugInput,
  ReserveEngineSlugInput,
  UpdateEngineInput,
} from './engines.validation';

export interface EnginesService {
  list: () => Promise<Engine[]>;
  get: (slug: string) => Promise<Engine>;
  /** The engine's gameplay data schema (spec 040); 404 for an unknown engine. */
  schemaOf: (slug: string) => Promise<EngineGameplaySchema>;
  update: (slug: string, input: UpdateEngineInput) => Promise<Engine>;
  listCores: (engineSlug: string) => Promise<Core[]>;
  listEngineSlugs: () => Promise<EngineSlugReservation[]>;
  getEngineSlug: (slug: string) => Promise<EngineSlugReservation>;
  reserveEngineSlug: (input: ReserveEngineSlugInput, by: string) => Promise<EngineSlugReservation>;
  listCoreSlugs: (engineSlug?: string) => Promise<CoreSlugReservation[]>;
  getCoreSlug: (engineSlug: string, slug: string) => Promise<CoreSlugReservation>;
  reserveCoreSlug: (
    engineSlug: string,
    input: ReserveCoreSlugInput,
    by: string,
  ) => Promise<CoreSlugReservation>;
}

export interface EnginesServiceDeps {
  repository: EnginesRepository;
  /** Called after a successful editorial change, e.g. to schedule a rebuild. */
  onChange?: (reason: string) => Promise<void>;
  /** Supplied by the apps feature (wired in app.ts): the app linked to an engine and its active schema (spec 040). */
  gameplaySchemaOf: GameplaySchemaOf;
  now?: () => Date;
}

export const toEngine = (row: EngineRecord): Engine => ({
  slug: row.slug,
  title: row.title,
  urlTemplate: row.urlTemplate,
  userType: row.userType,
  hasCoreLevel: row.hasCoreLevel,
  orientation: row.orientation,
  cacheable: row.cacheable,
  createdAt: row.createdAt.toISOString(),
});

const toCore = (row: CoreRecord): Core => ({
  engineSlug: row.engineSlug,
  slug: row.slug,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
});

const toCoreSlug = (row: CoreSlugReservationRecord): CoreSlugReservation => ({
  engineSlug: row.engineSlug,
  slug: row.slug,
  createdBy: row.createdBy,
  createdAt: row.createdAt.toISOString(),
});

export function createEnginesService({
  repository,
  onChange = () => Promise.resolve(),
  gameplaySchemaOf,
  now = () => new Date(),
}: EnginesServiceDeps): EnginesService {
  const requireEngine = async (slug: string): Promise<EngineRecord> => {
    const engine = await repository.findBySlug(slug);
    if (!engine) throw new NotFoundError(`Engine "${slug}" not found`);
    return engine;
  };

  const toReservation = (row: SlugReservationRecord, engine: EngineRecord | undefined): EngineSlugReservation => ({
    slug: row.slug,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    initialized: engine !== undefined,
    engine: engine ? toEngine(engine) : null,
  });

  const listEngineSlugs = async (): Promise<EngineSlugReservation[]> => {
    const [reserved, engines] = await Promise.all([repository.findEngineSlugReservations(), repository.findAll()]);
    const bySlug = new Map(engines.map((e) => [e.slug, e]));
    return reserved.map((r) => toReservation(r, bySlug.get(r.slug)));
  };

  return {
    list: async () => (await repository.findAll()).map(toEngine),

    get: async (slug) => toEngine(await requireEngine(slug)),

    schemaOf: async (slug) => {
      await requireEngine(slug);
      return { engineSlug: slug, ...(await gameplaySchemaOf(slug)) };
    },

    update: async (slug, input) => {
      await requireEngine(slug);
      const patch = {
        ...(input.orientation === undefined ? {} : { orientation: input.orientation }),
        ...(input.cacheable === undefined ? {} : { cacheable: input.cacheable }),
      };
      const updated = await repository.update(slug, patch);
      if (!updated) throw new NotFoundError(`Engine "${slug}" not found`);
      await onChange('engine settings changed');
      return toEngine(updated);
    },

    listCores: async (engineSlug) => {
      await requireEngine(engineSlug);
      return (await repository.findCores(engineSlug)).map(toCore);
    },

    listEngineSlugs,

    getEngineSlug: async (slug) => {
      const found = (await listEngineSlugs()).find((r) => r.slug === slug);
      if (!found) throw new NotFoundError(`Engine slug "${slug}" is not reserved`);
      return found;
    },

    reserveEngineSlug: async (input, by) => {
      const row = await repository.reserveEngineSlug({ slug: input.slug, createdBy: by, createdAt: now() });
      if (!row) {
        throw new ConflictError(`Engine slug "${input.slug}" is already reserved and cannot be reused`);
      }
      return toReservation(row, await repository.findBySlug(row.slug));
    },

    listCoreSlugs: async (engineSlug) =>
      (await repository.findCoreSlugReservations(engineSlug)).map(toCoreSlug),

    getCoreSlug: async (engineSlug, slug) => {
      const found = (await repository.findCoreSlugReservations(engineSlug)).find((r) => r.slug === slug);
      if (!found) throw new NotFoundError(`Core slug "${slug}" is not reserved for engine "${engineSlug}"`);
      return toCoreSlug(found);
    },

    reserveCoreSlug: async (engineSlug, input, by) => {
      const engine = await repository.findBySlug(engineSlug);
      if (!engine) {
        throw new BadRequestError(`Engine "${engineSlug}" is not initialized. Upload its engine ZIP first`);
      }
      if (!engine.hasCoreLevel) {
        throw new BadRequestError(`Engine "${engineSlug}" does not use a core content level`);
      }
      const row = await repository.reserveCoreSlug({
        engineSlug,
        slug: input.slug,
        createdBy: by,
        createdAt: now(),
      });
      if (!row) {
        throw new ConflictError(
          `Core slug "${input.slug}" is already reserved for engine "${engineSlug}" and cannot be reused`,
        );
      }
      return toCoreSlug(row);
    },
  };
}
