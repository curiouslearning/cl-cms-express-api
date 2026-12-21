// Apps: games with a saved content schema, their per-language contents, and the public content documents (spec 010).
import type { Router } from 'express';
import { createAppsRouter, createPublicContentsRouter } from './apps.routes';
import { createAppsService, type AppsService, type AppsServiceDeps } from './apps.service';
import { createSchemaVersionsService, type SchemaVersionsService } from './apps.schema-versions.service';
import { toUsage } from './apps.service';
import type { Usage } from './apps.types';

export { PUBLIC_CONTENTS_PATH } from './apps.service';
export { isReferenceKind, REFERENCE_KINDS, type ReferenceKind } from './apps.definition';
export { startUpSync, type StartUpSyncDeps, type StartUpSyncReport } from './apps.startup';
export { appsTools, type AppsToolsDeps } from './mcp/apps.tools';
export { appsAdminTools, type AppsAdminToolsDeps } from './mcp/apps.admin-tools';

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
export { countAppContentRows, countReferencesIn, createPostgresAppsRepository, seedApps } from './apps.repository.postgres';
export {
  appContentReferencesTable,
  appContentsTable,
  appContentVersionsTable,
  appSchemaActivationsTable,
  appSchemaVersionsTable,
  appSchemaProposalsTable,
  appsTable,
} from './apps.schema';
export type { SchemaProposalRecord, SchemaProposalsRepository } from './apps.proposals.repository';
export { createMockSchemaProposalsRepository } from './apps.proposals.repository.mock';
export { createPostgresSchemaProposalsRepository } from './apps.proposals.repository.postgres';
export type {
  App,
  AppContent,
  AppContentSummary,
  AppSummary,
  CheckResult,
  Definition,
  EngineAppSchema,
  EngineSchemaApp,
  ImportResult,
  Problem,
  SchemaVersion,
  SchemaVersionSummary,
  Usage,
  VersionSuggestion,
} from './apps.types';

export interface AppsModuleDeps extends Omit<AppsServiceDeps, 'versions'> {
  /** PUBLIC_API_BASE: the origin of `publicUrl` (default: the request's origin). */
  publicApiBase?: string | undefined;
}

export interface AppsModule {
  /** Mounted at /api/apps. */
  apps: Router;
  /**
   * References from live content versions (spec 017, contract §8.5), for the phonics delete guards and usages
   * (wired in app.ts): distinct contents referencing any target, and one usage per live content version.
   */
  references: {
    count: (targets: readonly { type: string; id: string }[]) => Promise<number>;
    usages: (targets: readonly { type: string; id: string }[]) => Promise<Usage[]>;
    /** Distinct (reference kind, target id, app) of every live reference (spec 019, the library's "used by"). */
    targetApps: () => Promise<{ refType: string; targetId: string; appId: string; appName: string }[]>;
    /** Whether an app exists (spec 019). */
    appExists: (id: string) => Promise<boolean>;
  };
  /** Mounted at PUBLIC_CONTENTS_PATH: public, any origin. */
  publicContents: Router;
  /**
   * The service behind the routes, for the gameplay data tools (CLT-158, PIN P9): REST and MCP share one service, so
   * one validator cache and one write path.
   */
  service: AppsService;
  /** The schema versions service behind the routes (the tools read the active schema). */
  versions: SchemaVersionsService;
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
  return {
    apps: createAppsRouter(service, versions, publicApiBase),
    publicContents: createPublicContentsRouter(service),
    service,
    versions,
    references: {
      count: (targets) => deps.repository.countReferences(targets),
      usages: async (targets) => (await deps.repository.findUsages(targets)).map(toUsage),
      targetApps: () => deps.repository.targetApps(),
      appExists: (id) => deps.repository.appExists(id),
    },
  };
}
