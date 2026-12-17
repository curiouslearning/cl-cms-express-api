import { assembleLanguageApps, assemblePublishedApps } from './language-apps.assemble';
import { loadLanguageAppsInputs, type LanguageAppsDeps } from './language-apps.inputs';
import type { LanguageAppList, PublishedManifest } from './language-apps.types';

export interface LanguageAppsBuilder {
  /** One language's app list: one load, one assemble. No writes. */
  build: (langCode: string) => Promise<LanguageAppList>;
  /** Several languages' app lists, in the given order: one load for all of them, one assemble each (spec 032). */
  buildAll: (langCodes: readonly string[]) => Promise<LanguageAppList[]>;
}

export interface LanguageAppsBuilderDeps extends LanguageAppsDeps {
  /**
   * #121 T018: the published manifest of each of the given languages (the game-manifests feature's
   * `publishedManifests`, wired in src/app.ts). With it the lists are the manifests' games with their pinned versions;
   * without it they are the automatic lists of spec 029 (the previous image's rule, kept for the change-over).
   */
  manifests?: (langCodes: readonly string[]) => Promise<readonly PublishedManifest[]>;
}

/** Composition function of the feature (spec 029): the builder the generator, the Apps tab and the preview call. */
export function createLanguageAppsBuilder(deps: LanguageAppsBuilderDeps): LanguageAppsBuilder {
  const { manifests } = deps;
  const buildAll = async (langCodes: readonly string[]): Promise<LanguageAppList[]> => {
    if (manifests === undefined) {
      const inputs = await loadLanguageAppsInputs(deps, langCodes);
      return langCodes.map((code) => assembleLanguageApps(inputs, code));
    }
    const [inputs, published] = await Promise.all([loadLanguageAppsInputs(deps, langCodes), manifests(langCodes)]);
    const byLanguage = new Map(published.map((manifest) => [manifest.langCode, manifest]));
    return langCodes.map((code) => assemblePublishedApps(inputs, code, byLanguage.get(code)));
  };
  return {
    build: async (langCode) => {
      const [list] = await buildAll([langCode]);
      if (list === undefined) throw new Error(`No app list was built for "${langCode}"`);
      return list;
    },
    buildAll,
  };
}
