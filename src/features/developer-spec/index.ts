import type { Router } from 'express';
import { createDeveloperSpecRouter, type DeveloperSpecRoutesDeps } from './developer-spec.routes';

export {
  DEVELOPER_SPEC_CATALOGUE,
  DEVELOPER_SPEC_DIR,
  DEVELOPER_SPEC_PATH,
  DeveloperSpecLoadError,
  loadDeveloperSpec,
} from './developer-spec.documents';
export type { DeveloperSpec, DeveloperSpecDocument, DeveloperSpecSummary } from './developer-spec.types';
export type { DeveloperSpecRoutesDeps } from './developer-spec.routes';
export { developerSpecTools } from './mcp/developer-spec.tools';

/** Composition root (CLT-131): the public read of the game developer spec, mounted at DEVELOPER_SPEC_PATH. */
export function developerSpecModule(deps: DeveloperSpecRoutesDeps): Router {
  return createDeveloperSpecRouter(deps);
}
