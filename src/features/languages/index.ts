import type { Router } from 'express';
import type { LanguagesRepository } from './languages.repository';
import { createLanguagesRouter } from './languages.routes';
import { createLanguagesService } from './languages.service';
import type { LangContentRef } from './languages.types';

export type { LanguageRecord, LanguagesRepository } from './languages.repository';
export { createMockLanguagesRepository } from './languages.repository.mock';
export type { LangContentRef, Language } from './languages.types';

export interface LanguagesModuleDeps {
  repository: LanguagesRepository;
  listLangContent: () => Promise<LangContentRef[]>;
}

/** Composition root for the languages feature. */
export function languagesModule(deps: LanguagesModuleDeps): Router {
  return createLanguagesRouter(createLanguagesService(deps));
}
