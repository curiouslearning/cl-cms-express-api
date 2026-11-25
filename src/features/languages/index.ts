import type { Router } from 'express';
import { createLanguagesRouter } from './languages.routes';
import { createLanguagesService, type LanguagesServiceDeps } from './languages.service';

export type { LanguageRecord, LanguagesRepository } from './languages.repository';
export { createMockLanguagesRepository } from './languages.repository.mock';
export {
  createPostgresLanguagesRepository,
  lockLanguageForShare,
  seedLanguages,
  type LanguageQueries,
} from './languages.repository.postgres';
export { languagesTable } from './languages.schema';
export type { LanguagesServiceDeps, SeedFromTemplateResult } from './languages.service';
export { languagesTools } from './mcp/languages.tools';
export type { LangContentRef, Language, LanguageCounts } from './languages.types';
export { languageCodeParamsSchema } from './languages.validation';

/** Composition root for the languages feature. */
export function languagesModule(deps: LanguagesServiceDeps): Router {
  return createLanguagesRouter(createLanguagesService(deps));
}
