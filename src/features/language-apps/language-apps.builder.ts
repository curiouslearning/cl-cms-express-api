import { assembleLanguageApps } from './language-apps.assemble';
import { loadLanguageAppsInputs, type LanguageAppsDeps } from './language-apps.inputs';
import type { LanguageAppList } from './language-apps.types';

export interface LanguageAppsBuilder {
  /** One language's app list: one load, one assemble. No writes. */
  build: (langCode: string) => Promise<LanguageAppList>;
  /** Several languages' app lists, in the given order: one load for all of them, one assemble each (spec 032). */
  buildAll: (langCodes: readonly string[]) => Promise<LanguageAppList[]>;
}

/** Composition function of the feature (spec 029): the builder the generator, the Apps tab and the preview call. */
export function createLanguageAppsBuilder(deps: LanguageAppsDeps): LanguageAppsBuilder {
  return {
    build: async (langCode) => assembleLanguageApps(await loadLanguageAppsInputs(deps, [langCode]), langCode),
    buildAll: async (langCodes) => {
      const inputs = await loadLanguageAppsInputs(deps, langCodes);
      return langCodes.map((code) => assembleLanguageApps(inputs, code));
    },
  };
}
