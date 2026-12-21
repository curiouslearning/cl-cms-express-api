import type { ContentItemRecord, ContentItemsRepository } from '@/features/content-items';
import type { CoreRecord, EngineRecord, EnginesRepository } from '@/features/engines';
import type { LanguageAppOverrideRecord, LanguageAppOverridesRepository } from './language-apps.repository';

/** What the app list is assembled from (spec 029 data-model "Loaded inputs"). One load serves many languages. */
export interface LanguageAppsInputs {
  /** Language packs of the requested languages (every language when none were given). */
  langPacks: ContentItemRecord[];
  enginePacks: ContentItemRecord[];
  corePacks: ContentItemRecord[];
  engines: EngineRecord[];
  cores: CoreRecord[];
  /** Overrides of the requested languages (every language when none were given). */
  overrides: LanguageAppOverrideRecord[];
}

/** Read-only ports of other features (wired in src/app.ts by the consumers). */
export interface LanguageAppsDeps {
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  engines: Pick<EnginesRepository, 'findAll' | 'findCores'>;
  /** Git Issue 124: read only by the start-up change-over; the list builder gives none and gets no override rows. */
  overrides?: Pick<LanguageAppOverridesRepository, 'findByLanguages'>;
}

const langPacksOf = async (
  contentItems: LanguageAppsDeps['contentItems'],
  langCodes: readonly string[] | undefined,
): Promise<ContentItemRecord[]> => {
  if (langCodes?.length === 1) return contentItems.findAll({ kind: 'lang', langCode: langCodes[0] });
  const all = await contentItems.findAll({ kind: 'lang' });
  if (langCodes === undefined) return all;
  const wanted = new Set(langCodes);
  return all.filter((item) => wanted.has(item.langCode));
};

/** Loads everything the app lists of the given languages (or of every language) need: five reads (six with an overrides port), no writes. */
export async function loadLanguageAppsInputs(
  deps: LanguageAppsDeps,
  langCodes?: readonly string[],
): Promise<LanguageAppsInputs> {
  const [langPacks, enginePacks, corePacks, engines, cores, overrides] = await Promise.all([
    langPacksOf(deps.contentItems, langCodes),
    deps.contentItems.findAll({ kind: 'engine' }),
    deps.contentItems.findAll({ kind: 'core' }),
    deps.engines.findAll(),
    deps.engines.findCores(),
    deps.overrides?.findByLanguages(langCodes) ?? [],
  ]);
  return { langPacks, enginePacks, corePacks, engines, cores, overrides };
}
