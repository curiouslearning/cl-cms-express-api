// Language asset sets (CLT-130, F25): which language-library assets a language's published apps use, and each app's
// check of required versus available. It informs only: nothing here blocks Publish (CLT-129 D18).
import type { Router } from 'express';
import { createLanguageAssetsRouter } from './language-assets.routes';
import { createLanguageAssetsService, type LanguageAssetsDeps, type LanguageAssetsService } from './language-assets.service';

export interface LanguageAssetsModule {
  /** `GET /:code/assets`, mounted at /api/languages. */
  router: Router;
  /** For Publish: the asset set of an app list it has already built. */
  forList: LanguageAssetsService['forList'];
}

/** Composition root of the feature. */
export function languageAssetsModule(deps: LanguageAssetsDeps): LanguageAssetsModule {
  const service = createLanguageAssetsService(deps);
  return { router: createLanguageAssetsRouter(service), forList: service.forList };
}

export type { LanguageAssetsDeps } from './language-assets.service';
export type { AppAssetCheck, LanguageAsset, LanguageAssetSet, LanguageAssets, SizeEstimate } from './language-assets.types';
