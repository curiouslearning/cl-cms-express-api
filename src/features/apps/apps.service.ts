import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, UnprocessableEntityError, ValidationError } from '@/shared/http/errors';
import { checkDefinition } from './apps.compile';
import { checkSchema, createValidatorCache, type ValidatorCache } from './apps.json-schema';
import type {
  AppContentPatch,
  AppContentRecord,
  AppContentSummaryRecord,
  AppPatch,
  AppRecord,
  AppsRepository,
} from './apps.repository';
import { SchemaFetchError, schemaUrlOf, type SchemaFetcher } from './apps.schema-fetcher';
import type { SchemaState, SchemaVersionsService } from './apps.schema-versions.service';
import type { App, AppContent, AppContentSummary, AppSummary } from './apps.types';
import type { CreateAppInput, CreateContentInput, UpdateAppInput, UpdateContentInput } from './apps.validation';

export interface AppsServiceDeps {
  repository: AppsRepository;
  /** Schema versions (spec 017): an app created with a definition saves it as its first version. */
  versions: SchemaVersionsService;
  /** Loads `<app url>/content-schema.json` (contract v2 §4); stubbed in tests. */
  fetchSchema: SchemaFetcher;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  /** Compiled content validators (default: a bounded cache per app, version and schema text). */
  validators?: ValidatorCache;
  now?: () => Date;
  generateId?: () => string;
}

export interface AppsService {
  listApps: () => Promise<AppSummary[]>;
  getApp: (id: string) => Promise<App>;
  /** `by` = the caller's email. With `definition`, it is saved as version 1; deprecated: `schema`, or fetched from the app. */
  createApp: (input: CreateAppInput, by: string) => Promise<App>;
  /** Fetches the app's schema again and stores it like a PATCH of `schema` (contents untouched). */
  reloadSchema: (id: string) => Promise<App>;
  updateApp: (id: string, input: UpdateAppInput) => Promise<App>;
  deleteApp: (id: string) => Promise<void>;

  // `base` = the public API origin (PUBLIC_API_BASE or the request's) for `publicUrl`.
  /** 404 when the app does not exist. */
  listContents: (appId: string, langCode: string | undefined, base: string) => Promise<AppContentSummary[]>;
  /** 404 unless the content belongs to the app. */
  getContent: (appId: string, contentId: string, base: string) => Promise<AppContent>;
  /** `by` = the caller's email. */
  createContent: (appId: string, input: CreateContentInput, by: string, base: string) => Promise<AppContent>;
  /** Re-validates the resulting document and stamps the app's current schema version, even for an empty patch. */
  updateContent: (
    appId: string,
    contentId: string,
    input: UpdateContentInput,
    by: string,
    base: string,
  ) => Promise<AppContent>;
  deleteContent: (appId: string, contentId: string) => Promise<void>;
  /** The stored document of any content, for the public endpoint (404 when unknown). */
  publicDocument: (contentId: string) => Promise<Record<string, unknown>>;
}

/** Where contents are served without credentials (mounted by app.ts). */
export const PUBLIC_CONTENTS_PATH = '/api/public/contents';

export const publicUrlOf = (base: string, contentId: string): string => `${base}${PUBLIC_CONTENTS_PATH}/${contentId}`;

const toContentSummary = (row: AppContentSummaryRecord, base: string): AppContentSummary => ({
  id: row.id,
  appId: row.appId,
  name: row.name,
  langCode: row.langCode,
  schemaVersion: row.schemaVersion,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  publicUrl: publicUrlOf(base, row.id),
});

const toContent = (row: AppContentRecord, base: string): AppContent => ({
  ...toContentSummary(row, base),
  data: row.data,
  createdBy: row.createdBy,
  updatedBy: row.updatedBy,
});

const unknownLanguage = (code: string) =>
  new ValidationError(`Unknown language "${code}"`, [{ path: ['langCode'], message: `Unknown language "${code}"` }]);

const toSummary = (row: AppRecord, contentCount: number, state: SchemaState): AppSummary => ({
  id: row.id,
  name: row.name,
  url: row.url,
  schemaVersion: row.schemaVersion,
  contentCount,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  schemaRevision: state.schemaRevision,
  latestSchemaRevision: state.latestSchemaRevision,
  schemaStatus: state.schemaStatus,
});

export const toApp = (row: AppRecord, contentCount: number, state: SchemaState): App => ({
  ...toSummary(row, contentCount, state),
  schema: row.schema,
  createdBy: row.createdBy,
  schemaUrl: schemaUrlOf(row.url),
  schemaFetchedAt: row.schemaFetchedAt?.toISOString() ?? null,
  ...(state.schemaProblems === undefined ? {} : { schemaProblems: state.schemaProblems }),
});

/**
 * The version of a usable schema, or a 400 naming the problem under `schema`; `source` names where a fetched schema
 * came from.
 */
export const schemaVersionOf = (schema: unknown, source?: string): string => {
  const checked = checkSchema(schema);
  if (!checked.ok) {
    const message = source === undefined ? checked.message : `The schema fetched from ${source} is not usable: ${checked.message}`;
    throw new ValidationError(message, [{ path: ['schema'], message }]);
  }
  return checked.version;
};

/** A fetched schema and its version; fetch problems are 422 SCHEMA_FETCH_FAILED, unusable schemas 400. */
async function fetchUsableSchema(
  fetchSchema: SchemaFetcher,
  appUrl: string,
): Promise<{ schema: Record<string, unknown>; schemaVersion: string }> {
  const schemaUrl = schemaUrlOf(appUrl);
  let schema: Record<string, unknown>;
  try {
    schema = await fetchSchema(schemaUrl);
  } catch (error: unknown) {
    if (!(error instanceof SchemaFetchError)) throw error;
    throw new UnprocessableEntityError('SCHEMA_FETCH_FAILED', `Could not fetch the app schema from ${schemaUrl}: ${error.reason}`);
  }
  return { schema, schemaVersion: schemaVersionOf(schema, schemaUrl) };
}

const appNotFound = (id: string) => new NotFoundError(`App ${id} not found`);
const nameTaken = (name: string) => new ConflictError(`An app named "${name}" already exists`);
const contentNotFound = (id: string) => new NotFoundError(`Content ${id} not found`);
const contentNameTaken = (name: string, langCode: string) =>
  new ConflictError(`A content named "${name}" already exists for this app in "${langCode}"`);

export function createAppsService({
  repository,
  versions,
  fetchSchema,
  languageExists,
  validators = createValidatorCache(),
  now = () => new Date(),
  generateId = randomUUID,
}: AppsServiceDeps): AppsService {
  const countOf = async (id: string): Promise<number> => (await repository.contentCounts()).get(id) ?? 0;
  const appOf = async (row: AppRecord): Promise<App> => toApp(row, await countOf(row.id), await versions.stateOf(row));

  const findApp = async (id: string): Promise<AppRecord> => {
    const row = await repository.findApp(id);
    if (!row) throw appNotFound(id);
    return row;
  };

  const findContent = async (appId: string, contentId: string): Promise<AppContentRecord> => {
    const row = await repository.findContent(contentId);
    if (row?.appId !== appId) throw contentNotFound(contentId);
    return row;
  };

  /** 422 CONTENT_INVALID listing the problems (at most 50; the message gives the total). */
  const validateDocument = (app: AppRecord, data: Record<string, unknown>): void => {
    const result = validators.validate(app, data);
    if (result.valid) return;
    const problems = `${String(result.total)} problem${result.total === 1 ? '' : 's'}`;
    throw new UnprocessableEntityError(
      'CONTENT_INVALID',
      `Content does not match the app schema ${app.schemaVersion} (${problems})`,
      result.issues,
    );
  };

  return {
    listApps: async () => {
      const [apps, counts] = await Promise.all([repository.listApps(), repository.contentCounts()]);
      const states = await versions.statesOf(apps);
      return apps.flatMap((row) => {
        const state = states.get(row.id);
        return state === undefined ? [] : [toSummary(row, counts.get(row.id) ?? 0, state)];
      });
    },

    getApp: async (id) => appOf(await findApp(id)),

    createApp: async ({ name, url, schema: uploaded, definition }, by) => {
      if (definition !== undefined) {
        // Checked before the app exists, so an invalid definition creates nothing.
        const check = checkDefinition(definition);
        if (!check.ok || !check.compiled) {
          throw new UnprocessableEntityError(
            'SCHEMA_DEFINITION_INVALID',
            `The definition has ${String(check.errors.length)} error${check.errors.length === 1 ? '' : 's'}`,
            { errors: check.errors, warnings: check.warnings, versionSuggestion: check.versionSuggestion },
          );
        }
        const at = now();
        const row = await repository.insertApp({
          id: generateId(),
          name,
          url,
          schema: check.compiled,
          schemaVersion: definition.schemaVersion,
          schemaFetchedAt: null,
          activeSchemaId: null,
          createdAt: at,
          updatedAt: at,
          createdBy: by,
        });
        if (row === 'taken') throw nameTaken(name);
        await versions.saveDefinition(row, definition, null, { source: 'builder', sourceUrl: null }, by, { check });
        return appOf(await findApp(row.id));
      }
      let schema: Record<string, unknown>;
      let schemaVersion: string;
      if (uploaded === undefined) {
        // A taken name never costs a fetch (the insert still catches a racing one).
        if ((await repository.listApps()).some((app) => app.name === name)) throw nameTaken(name);
        ({ schema, schemaVersion } = await fetchUsableSchema(fetchSchema, url));
      } else {
        schema = uploaded;
        schemaVersion = schemaVersionOf(schema);
      }
      const at = now();
      const row = await repository.insertApp({
        id: generateId(),
        name,
        url,
        schema,
        schemaVersion,
        schemaFetchedAt: uploaded === undefined ? at : null,
        activeSchemaId: null,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
      });
      if (row === 'taken') throw nameTaken(name);
      return appOf(row);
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
      return appOf(row);
    },

    reloadSchema: async (id) => {
      const { schema, schemaVersion } = await fetchUsableSchema(fetchSchema, (await findApp(id)).url);
      const at = now();
      const row = await repository.updateApp(id, { schema, schemaVersion, schemaFetchedAt: at, updatedAt: at });
      // Deleted meanwhile; a schema patch cannot take a name.
      if (typeof row !== 'object') throw appNotFound(id);
      return appOf(row);
    },

    deleteApp: async (id) => {
      const outcome = await repository.deleteApp(id);
      if (outcome === 'not-found') throw appNotFound(id);
      if (outcome === 'in-use') throw new ConflictError(`App ${id} still has contents; delete them first`);
    },

    listContents: async (appId, langCode, base) => {
      await findApp(appId);
      return (await repository.listContents(appId, langCode)).map((row) => toContentSummary(row, base));
    },

    getContent: async (appId, contentId, base) => toContent(await findContent(appId, contentId), base),

    createContent: async (appId, { name, langCode, data }, by, base) => {
      const app = await findApp(appId);
      if (!(await languageExists(langCode))) throw unknownLanguage(langCode);
      validateDocument(app, data);
      const at = now();
      const row = await repository.insertContent({
        id: generateId(),
        appId,
        name,
        langCode,
        schemaVersion: app.schemaVersion,
        data,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
        updatedBy: by,
        syncedAt: null,
      });
      if (row === 'no-app') throw appNotFound(appId);
      if (row === 'no-language') throw unknownLanguage(langCode);
      if (row === 'taken') throw contentNameTaken(name, langCode);
      return toContent(row, base);
    },

    updateContent: async (appId, contentId, { name, langCode, data }, by, base) => {
      const current = await findContent(appId, contentId);
      const app = await findApp(appId);
      if (langCode !== undefined && langCode !== current.langCode && !(await languageExists(langCode))) {
        throw unknownLanguage(langCode);
      }
      const document = data ?? current.data;
      validateDocument(app, document);
      const patch: AppContentPatch = { schemaVersion: app.schemaVersion, updatedAt: now(), updatedBy: by };
      if (name !== undefined) patch.name = name;
      if (langCode !== undefined) patch.langCode = langCode;
      if (data !== undefined) patch.data = data;
      const row = await repository.updateContent(contentId, patch);
      if (row === 'not-found') throw contentNotFound(contentId);
      if (row === 'no-language') throw unknownLanguage(langCode ?? current.langCode);
      if (row === 'taken') throw contentNameTaken(name ?? current.name, langCode ?? current.langCode);
      return toContent(row, base);
    },

    deleteContent: async (appId, contentId) => {
      await findContent(appId, contentId);
      if ((await repository.deleteContent(contentId)) === 'not-found') throw contentNotFound(contentId);
    },

    publicDocument: async (contentId) => {
      const row = await repository.findContent(contentId);
      if (!row) throw contentNotFound(contentId);
      return row.data;
    },
  };
}
