import type { Router } from 'express';
import { readRequirementsFile } from './requirements.package';
import { createRequirementsRouter } from './requirements.routes';
import { createRequirementsService, type RequirementsService, type RequirementsServiceDeps } from './requirements.service';
import { REQUIREMENT_SETS } from './requirements.sets';

export { engineRequirementVersionsTable, requirementActivationsTable } from './requirements.schema';
export { createMockRequirementsRepository } from './requirements.repository.mock';
export { createPostgresRequirementsRepository } from './requirements.repository.postgres';
export type { RequirementsRepository } from './requirements.repository';
export type { LibraryItemsPort, LibraryItemsQuery, PackageOutcome, StoredPackage } from './requirements.service';
export type { AssetCheck, CheckReader, CheckResult, MatchedItem, RequirementList, RequirementSet } from './requirements.types';
export { requirementsTools } from './mcp/requirements.tools';
export { requirementsWriteTools } from './mcp/requirements.write-tools';

export interface RequirementsModule {
  router: Router;
  /** For the content-items feature: reads an uploaded engine or book ZIP's requirements file, and saves it later (D4). */
  openPackage: RequirementsService['openPackage'];
  /** For other features (CLT-130): the check of one game or book in one language, with every rule's matched items. */
  checkAssets: RequirementsService['checkAssets'];
  /** For the MCP tools (CLT-159): the list in force, and its check in one language, as the REST reads answer them. */
  get: RequirementsService['get'];
  check: RequirementsService['check'];
  /** For the MCP admin tools (Git Issue #113): the writes REST keeps to admins. */
  save: RequirementsService['save'];
  activate: RequirementsService['activate'];
  dryRun: RequirementsService['dryRun'];
  importFile: RequirementsService['importFile'];
}

/**
 * Composition root for the requirements POC (CLT-129). An engine is checked against its active version, or else its
 * built-in draft (only `ftm` has one).
 */
export function requirementsModule(deps: Omit<RequirementsServiceDeps, 'drafts' | 'readPackage'>): RequirementsModule {
  const service = createRequirementsService({ ...deps, drafts: REQUIREMENT_SETS, readPackage: readRequirementsFile });
  return {
    router: createRequirementsRouter(service),
    openPackage: service.openPackage,
    checkAssets: service.checkAssets,
    get: service.get,
    check: service.check,
    save: service.save,
    activate: service.activate,
    dryRun: service.dryRun,
    importFile: service.importFile,
  };
}
