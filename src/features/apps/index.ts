// Apps: games with a saved content schema, their per-language contents, and the public content documents (spec 010).
import type { Router } from 'express';
import { createAppsRouter } from './apps.routes';
import { createAppsService, type AppsServiceDeps } from './apps.service';

export type {
  AppContentRecord,
  AppContentSummaryRecord,
  AppRecord,
  AppsRepository,
  AppsSeed,
} from './apps.repository';
export { ftmEnglishStarterFixture, ftmSchemaFixture } from './apps.fixtures';
export { createMockAppsRepository } from './apps.repository.mock';
export {
  createHttpSchemaFetcher,
  SchemaFetchError,
  schemaUrlOf,
  type SchemaFetcher,
} from './apps.schema-fetcher';
export { countAppContentRows, createPostgresAppsRepository, seedApps } from './apps.repository.postgres';
export { appContentsTable, appsTable } from './apps.schema';
export type { App, AppContent, AppContentSummary, AppSummary } from './apps.types';

export type AppsModuleDeps = AppsServiceDeps;

export interface AppsModule {
  /** Mounted at /api/apps. */
  apps: Router;
}

/** Composition root for the apps feature. */
export function appsModule(deps: AppsModuleDeps): AppsModule {
  return { apps: createAppsRouter(createAppsService(deps)) };
}
