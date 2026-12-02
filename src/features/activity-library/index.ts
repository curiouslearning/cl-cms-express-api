// Activity library (CLT-132, F6): the uploaded engines, books and language packs organized as a three-tier tree, with
// the detail a page needs. A read model: no table, no write route. Everyone signed in reads it; changes go through the
// existing (editor-only) routes.
import type { Router } from 'express';
import { createActivityLibraryRouter } from './activity-library.routes';
import { createActivityLibraryService, type ActivityLibraryDeps } from './activity-library.service';

/** Composition root: the read-only router, mounted at /api/activity-library. */
export function activityLibraryModule(deps: ActivityLibraryDeps): Router {
  return createActivityLibraryRouter(createActivityLibraryService(deps));
}

export { createActivityLibraryService } from './activity-library.service';
export type { ActivityLibraryDeps, ActivityLibraryService } from './activity-library.service';
export type {
  ActivityBook,
  ActivityBookDetail,
  ActivityEngine,
  ActivityEngineDetail,
  ActivityKind,
  ActivityLangApp,
  ActivityLangDetail,
  ActivityLanguage,
  ActivityLibrary,
  EngineSettings,
  RequirementsSummary,
  TierSummary,
  TierVersion,
} from './activity-library.types';
