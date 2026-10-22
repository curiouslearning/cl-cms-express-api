// Apps: games with a saved content schema, their per-language contents, and the public content documents (spec 010).
import type { Router } from 'express';
import { createAppsRouter, createPublicContentsRouter } from './apps.routes';
import { createAppsService, type AppsServiceDeps } from './apps.service';
import { createSchemaVersionsService } from './apps.schema-versions.service';

export { PUBLIC_CONTENTS_PATH } from './apps.service';
export { startUpSync, type StartUpSyncDeps, type StartUpSyncReport } from './apps.startup';

export type {
  AppContentRecord,
  AppContentSummaryRecord,
  AppRecord,
  AppSchemaActivationRecord,
  AppSchemaVersionRecord,
  AppsRepository,
  AppsSeed,
} from './apps.repository';
export {
  FTM_APP_ID,
  FTM_APP_URL,
  ftmDefinitionFixture,
  ftmEnglishStarterFixture,
  ftmSchemaFixture,
  ftmSchemaVersionFixture,
} from './apps.fixtures';
export { createMockAppsRepository } from './apps.repository.mock';
export {
  createHttpSchemaFetcher,
  SchemaFetchError,
  schemaUrlOf,
  type SchemaFetcher,
} from './apps.schema-fetcher';
export { countAppContentRows, createPostgresAppsRepository, seedApps } from './apps.repository.postgres';
export {
  appContentReferencesTable,
  appContentsTable,
  appContentVersionsTable,
  appSchemaActivationsTable,
  appSchemaVersionsTable,
  appsTable,
} from './apps.schema';
export type {
  App,
  AppContent,
  AppContentSummary,
  AppSummary,
  CheckResult,
  Definition,
  ImportResult,
  Problem,
  SchemaVersion,
  SchemaVersionSummary,
  VersionSuggestion,
} from './apps.types';

export interface AppsModuleDeps extends Omit<AppsServiceDeps, 'versions'> {
  /** PUBLIC_API_BASE: the origin of `publicUrl` (default: the request's origin). */
  publicApiBase?: string | undefined;
}

export interface AppsModule {
  /** Mounted at /api/apps. */
  apps: Router;
  /** Mounted at PUBLIC_CONTENTS_PATH: public, any origin. */
  publicContents: Router;
}

/** Composition root for the apps feature. */
export function appsModule({ publicApiBase, ...deps }: AppsModuleDeps): AppsModule {
  const versions = createSchemaVersionsService({
    repository: deps.repository,
    fetchSchema: deps.fetchSchema,
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.generateId ? { generateId: deps.generateId } : {}),
  });
  const service = createAppsService({ ...deps, versions });
  return { apps: createAppsRouter(service, versions, publicApiBase), publicContents: createPublicContentsRouter(service) };
}
