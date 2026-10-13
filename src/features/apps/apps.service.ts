import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/http/errors';
import { checkSchema } from './apps.json-schema';
import type { AppPatch, AppRecord, AppsRepository } from './apps.repository';
import { schemaUrlOf } from './apps.schema-fetcher';
import type { App, AppSummary } from './apps.types';
import type { CreateAppInput, UpdateAppInput } from './apps.validation';

export interface AppsServiceDeps {
  repository: AppsRepository;
  now?: () => Date;
  generateId?: () => string;
}

export interface AppsService {
  listApps: () => Promise<AppSummary[]>;
  getApp: (id: string) => Promise<App>;
  /** `by` = the caller's email. */
  createApp: (input: CreateAppInput, by: string) => Promise<App>;
  updateApp: (id: string, input: UpdateAppInput) => Promise<App>;
  deleteApp: (id: string) => Promise<void>;
}

const toSummary = (row: AppRecord, contentCount: number): AppSummary => ({
  id: row.id,
  name: row.name,
  url: row.url,
  schemaVersion: row.schemaVersion,
  contentCount,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export const toApp = (row: AppRecord, contentCount: number): App => ({
  ...toSummary(row, contentCount),
  schema: row.schema,
  createdBy: row.createdBy,
  schemaUrl: schemaUrlOf(row.url),
  schemaFetchedAt: row.schemaFetchedAt?.toISOString() ?? null,
});

/** The version of a usable schema, or a 400 naming the problem under `schema`. */
export const schemaVersionOf = (schema: unknown): string => {
  const checked = checkSchema(schema);
  if (!checked.ok) throw new ValidationError(checked.message, [{ path: ['schema'], message: checked.message }]);
  return checked.version;
};

const appNotFound = (id: string) => new NotFoundError(`App ${id} not found`);
const nameTaken = (name: string) => new ConflictError(`An app named "${name}" already exists`);

export function createAppsService({ repository, now = () => new Date(), generateId = randomUUID }: AppsServiceDeps): AppsService {
  const countOf = async (id: string): Promise<number> => (await repository.contentCounts()).get(id) ?? 0;

  const findApp = async (id: string): Promise<AppRecord> => {
    const row = await repository.findApp(id);
    if (!row) throw appNotFound(id);
    return row;
  };

  return {
    listApps: async () => {
      const [apps, counts] = await Promise.all([repository.listApps(), repository.contentCounts()]);
      return apps.map((row) => toSummary(row, counts.get(row.id) ?? 0));
    },

    getApp: async (id) => toApp(await findApp(id), await countOf(id)),

    createApp: async ({ name, url, schema }, by) => {
      const schemaVersion = schemaVersionOf(schema);
      const at = now();
      const row = await repository.insertApp({
        id: generateId(),
        name,
        url,
        schema,
        schemaVersion,
        schemaFetchedAt: null,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
      });
      if (row === 'taken') throw nameTaken(name);
      return toApp(row, 0);
    },

    updateApp: async (id, { name, url, schema }) => {
      const patch: AppPatch = {};
      if (name !== undefined) patch.name = name;
      if (url !== undefined) patch.url = url;
      if (schema !== undefined) {
        patch.schemaVersion = schemaVersionOf(schema);
        patch.schema = schema;
        // An uploaded schema (contract v2 §4).
        patch.schemaFetchedAt = null;
      }
      if (Object.keys(patch).length > 0) patch.updatedAt = now();
      const row = await repository.updateApp(id, patch);
      if (row === 'not-found') throw appNotFound(id);
      if (row === 'taken') throw nameTaken(name ?? '');
      return toApp(row, await countOf(id));
    },

    deleteApp: async (id) => {
      const outcome = await repository.deleteApp(id);
      if (outcome === 'not-found') throw appNotFound(id);
      if (outcome === 'in-use') throw new ConflictError(`App ${id} still has contents; delete them first`);
    },
  };
}
