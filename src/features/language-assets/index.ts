// Language asset sets (CLT-130, F25): the library items a language's visible apps' rules match and its live content
// documents point at, and each visible app's check of required versus available. It informs only: nothing here blocks
// Publish (CLT-129 D18).
import type { Router } from 'express';
import { createLanguageAssetsRouter } from './language-assets.routes';
import { createLanguageAssetsService, type LanguageAssetsDeps, type LanguageAssetsService } from './language-assets.service';

export interface LanguageAssetsModule {
  /** `GET /:code/assets`, mounted at /api/languages. */
  router: Router;
  /** For Publish: the asset set of an app list it has already built. */
  forList: LanguageAssetsService['forList'];
  /** For the activity library (CLT-132): one app's check in one language, whatever the app's state. */
  checkOne: LanguageAssetsService['checkOne'];
  /** For the manifests (#121): several apps' checks in one language, reading its library once. */
  checkMany: LanguageAssetsService['checkMany'];
}

/** Composition root of the feature. */
export function languageAssetsModule(deps: LanguageAssetsDeps): LanguageAssetsModule {
  const service = createLanguageAssetsService(deps);
  return { router: createLanguageAssetsRouter(service), forList: service.forList, checkOne: service.checkOne, checkMany: service.checkMany };
}

export type { LanguageAssetsDeps } from './language-assets.service';
export type { AppAssetCheck, AppAssetUse, DetailedAppCheck, LanguageAsset, LanguageAssetSet, LanguageAssets, SizeEstimate } from './language-assets.types';
