import { assemblePublishedApps } from './language-apps.assemble';
import { loadLanguageAppsInputs, type LanguageAppsDeps } from './language-apps.inputs';
import type { LanguageAppList, PublishedManifest } from './language-apps.types';

export interface LanguageAppsBuilder {
  /** One language's app list: one load, one assemble. No writes. */
  build: (langCode: string) => Promise<LanguageAppList>;
  /** Several languages' app lists, in the given order: one load for all of them, one assemble each (spec 032). */
  buildAll: (langCodes: readonly string[]) => Promise<LanguageAppList[]>;
}

export interface LanguageAppsBuilderDeps extends Omit<LanguageAppsDeps, 'overrides'> {
  /**
   * #121 T018: the published manifest of each of the given languages (the game-manifests feature's
   * `publishedManifests`, wired in src/app.ts): the lists are the manifests' games with their pinned versions. #124:
   * required; the automatic list of spec 029 (`assembleLanguageApps`) is left to the start-up change-over.
   */
  manifests: (langCodes: readonly string[]) => Promise<readonly PublishedManifest[]>;
}

/** Composition function of the feature (spec 029): the builder the generator, the Apps tab and the preview call. */
export function createLanguageAppsBuilder(deps: LanguageAppsBuilderDeps): LanguageAppsBuilder {
  const { manifests } = deps;
  const buildAll = async (langCodes: readonly string[]): Promise<LanguageAppList[]> => {
    const [inputs, published] = await Promise.all([loadLanguageAppsInputs({ contentItems: deps.contentItems, engines: deps.engines }, langCodes), manifests(langCodes)]);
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
