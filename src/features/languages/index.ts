import type { Router } from 'express';
import { createLanguagesRouter } from './languages.routes';
import { createLanguagesService, type LanguagesServiceDeps } from './languages.service';

export type { LanguageRecord, LanguagesRepository } from './languages.repository';
export { createMockLanguagesRepository } from './languages.repository.mock';
export type { LangContentRef, Language } from './languages.types';

/** Composition root for the languages feature. */
export function languagesModule(deps: LanguagesServiceDeps): Router {
  return createLanguagesRouter(createLanguagesService(deps));
}
