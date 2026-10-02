import { BadRequestError, ConflictError, NotFoundError } from '@/shared/http/errors';
import type {
  CoreRecord,
  CoreSlugReservationRecord,
  EngineRecord,
  EnginesRepository,
} from './engines.repository';
import type { Core, CoreSlugReservation, Engine, EngineSlugReservation } from './engines.types';
import type {
  ReserveCoreSlugInput,
  ReserveEngineSlugInput,
  UpdateEngineInput,
} from './engines.validation';

export interface EnginesService {
  list: () => Promise<Engine[]>;
  get: (slug: string) => Promise<Engine>;
  update: (slug: string, input: UpdateEngineInput) => Promise<Engine>;
  listCores: (engineSlug: string) => Promise<Core[]>;
  listEngineSlugs: () => Promise<EngineSlugReservation[]>;
  reserveEngineSlug: (input: ReserveEngineSlugInput, by: string) => Promise<EngineSlugReservation>;
  listCoreSlugs: (engineSlug: string) => Promise<CoreSlugReservation[]>;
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
  now?: () => Date;
}

export const toEngine = (row: EngineRecord): Engine => ({
  slug: row.slug,
  title: row.title,
  urlTemplate: row.urlTemplate,
  userType: row.userType,
  hasCoreLevel: row.hasCoreLevel,
  orientation: row.orientation,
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
  now = () => new Date(),
}: EnginesServiceDeps): EnginesService {
  const requireEngine = async (slug: string): Promise<EngineRecord> => {
    const engine = await repository.findBySlug(slug);
    if (!engine) throw new NotFoundError(`Engine "${slug}" not found`);
    return engine;
  };

  return {
    list: async () => (await repository.findAll()).map(toEngine),

    get: async (slug) => toEngine(await requireEngine(slug)),

    update: async (slug, input) => {
      await requireEngine(slug);
      const updated = await repository.updateOrientation(slug, input.orientation);
      if (!updated) throw new NotFoundError(`Engine "${slug}" not found`);
      await onChange('engine orientation changed');
      return toEngine(updated);
    },

    listCores: async (engineSlug) => {
      await requireEngine(engineSlug);
      return (await repository.findCores(engineSlug)).map(toCore);
    },

    listEngineSlugs: async () => {
      const [reserved, engines] = await Promise.all([
        repository.findEngineSlugReservations(),
        repository.findAll(),
      ]);
      const initialized = new Set(engines.map((e) => e.slug));
      return reserved.map((r) => ({
        slug: r.slug,
        createdBy: r.createdBy,
        createdAt: r.createdAt.toISOString(),
        initialized: initialized.has(r.slug),
      }));
    },

    reserveEngineSlug: async (input, by) => {
      const row = await repository.reserveEngineSlug({ slug: input.slug, createdBy: by, createdAt: now() });
      if (!row) {
        throw new ConflictError(`Engine slug "${input.slug}" is already reserved and cannot be reused`);
      }
      const initialized = (await repository.findBySlug(row.slug)) !== undefined;
      return { slug: row.slug, createdBy: row.createdBy, createdAt: row.createdAt.toISOString(), initialized };
    },

    listCoreSlugs: async (engineSlug) =>
      (await repository.findCoreSlugReservations(engineSlug)).map(toCoreSlug),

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
