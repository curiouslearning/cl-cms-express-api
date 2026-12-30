// Language app lists (spec 029, CLT-206): which apps a language has, with which packs, and what blocks them. Spec 035
// (CLT-213) adds the editor routes under /api/languages/:code/apps.
import type { Router } from 'express';
import { createLanguageAppOverridesService, type LanguageAppOverridesDeps } from './language-apps.overrides';
import { createLanguageAppsRouter } from './language-apps.routes';

/** Composition root of the editor routes: `GET /:code/apps` and the override changes, mounted at /api/languages. */
export function languageAppsModule(deps: LanguageAppOverridesDeps): Router {
  return createLanguageAppsRouter(createLanguageAppOverridesService(deps));
}

export type { LanguageAppOverridesDeps } from './language-apps.overrides';
// Spec 039 (CLT-236): the same service as MCP tools.
export { languageAppsTools } from './mcp/language-apps.tools';
export { assembleLanguageApps, assembleManifestApps, assemblePublishedApps } from './language-apps.assemble';
export { createLanguageAppsBuilder } from './language-apps.builder';
export type { LanguageAppsBuilder, LanguageAppsBuilderDeps } from './language-apps.builder';
export { loadLanguageAppsInputs } from './language-apps.inputs';
export type { LanguageAppsDeps, LanguageAppsInputs } from './language-apps.inputs';
export { languageAppParamsSchema } from './language-apps.validation';
export { LIVE_VERSION_GUARDED_FOLDERS, pickLiveVersion } from './language-apps.live-version';
export { APP_STATES } from './language-apps.types';
export type {
  AppEngineSettings,
  AppIcon,
  AppProblem,
  AppProblemCode,
  AppState,
  ChosenPack,
  LanguageApp,
  LanguageAppList,
  ManifestEntryPins,
  ManifestState,
  PackRef,
  PublishedManifest,
} from './language-apps.types';
export type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from './language-apps.repository';
export { languageAppOverridesFixtures } from './language-apps.fixtures';
export { createMockLanguageAppOverridesRepository } from './language-apps.repository.mock';
export {
  createPostgresLanguageAppOverridesRepository,
  deleteLanguageAppOverrides,
} from './language-apps.repository.postgres';
export { languageAppOverridesTable } from './language-apps.schema';
