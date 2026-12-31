// Apps: games with a saved content schema, their per-language contents, and the public content documents (spec 010).
import type { Router } from 'express';
import type { Logger } from '@/shared/http/logging';
import { createAppsRouter, createPublicContentsRouter } from './apps.routes';
import { createAppsService, type AppsService, type AppsServiceDeps } from './apps.service';
import { createSchemaVersionsService, type SchemaVersionsService } from './apps.schema-versions.service';
import type { SchemaProposalsRepository } from './apps.proposals.repository';
import { createSchemaProposalsService, type SchemaProposalsService } from './apps.proposals.service';
import { toUsage } from './apps.service';
import type { Usage } from './apps.types';

export { CONTENT_SCHEMA_VERSION_HEADER } from './apps.routes';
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
  appContentDraftsTable,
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
export type { SchemaPackage, SchemaPackageOutcome } from './apps.proposals.service';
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
  SchemaProposal,
  SchemaVersion,
  SchemaVersionSummary,
  Usage,
  VersionSuggestion,
} from './apps.types';

export interface AppsModuleDeps extends Omit<AppsServiceDeps, 'versions'> {
  /** Each app's schema proposal, from its engine's uploads (Git Issue #119). */
  proposals: SchemaProposalsRepository;
  /** Where a failure to keep a proposal is logged (Git Issue #119). */
  logger?: Pick<Logger, 'warn'>;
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
  /**
   * Git Issue #119: reads an engine ZIP's content-schema.json while the upload is still in its temporary file and
   * returns the step that keeps it as the linked app's proposal once the upload is recorded (wired in app.ts).
   */
  openPackage: SchemaProposalsService['openPackage'];
}

/** Composition root for the apps feature. */
export function appsModule({ publicApiBase, proposals: proposalsRepository, logger, ...deps }: AppsModuleDeps): AppsModule {
  const versions = createSchemaVersionsService({
    repository: deps.repository,
    fetchSchema: deps.fetchSchema,
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.generateId ? { generateId: deps.generateId } : {}),
  });
  const base = createAppsService({ ...deps, versions });
  // An app's proposal goes with it, whether REST or an MCP tool deletes it.
  const service: AppsService = {
    ...base,
    deleteApp: async (id) => {
      await base.deleteApp(id);
      await proposalsRepository.remove(id);
    },
  };
  const proposals = createSchemaProposalsService({
    proposals: proposalsRepository,
    apps: deps.repository,
    versions,
    ...(deps.now ? { now: deps.now } : {}),
    ...(logger ? { logger } : {}),
  });
  return {
    apps: createAppsRouter(service, versions, proposals, publicApiBase),
    openPackage: proposals.openPackage,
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
