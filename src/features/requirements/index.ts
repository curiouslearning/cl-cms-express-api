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
export type { CheckResult, RequirementList, RequirementSet } from './requirements.types';

export interface RequirementsModule {
  router: Router;
  /** For the content-items feature: reads an uploaded engine or book ZIP's requirements file, and saves it later (D4). */
  openPackage: RequirementsService['openPackage'];
}

/**
 * Composition root for the requirements POC (CLT-129). An engine is checked against its active version, or else its
 * built-in draft (only `ftm` has one).
 */
export function requirementsModule(deps: Omit<RequirementsServiceDeps, 'drafts' | 'readPackage'>): RequirementsModule {
  const service = createRequirementsService({ ...deps, drafts: REQUIREMENT_SETS, readPackage: readRequirementsFile });
  return { router: createRequirementsRouter(service), openPackage: service.openPackage };
}
