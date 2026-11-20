import type { LanguageAppsBuilder } from '@/features/language-apps';
import type { LanguagesRepository } from '@/features/languages';
import type { V2Snapshot } from '@/features/v2-publish';

export interface V2SnapshotLoaderDeps {
  languages: Pick<LanguagesRepository, 'findAll'>;
  /** The spec 029 builder: one load for every language, one assemble each. */
  apps: Pick<LanguageAppsBuilder, 'buildAll'>;
}

/** What one publish is generated from: the revision, its publish time, and every language with its app list. */
export type V2SnapshotLoader = (meta: { revision: number; publishedAt: string }) => Promise<V2Snapshot>;

/**
 * Reads the current CMS data for the generator (spec 032 research R4). The reads are not one transaction: an edit made
 * meanwhile may or may not be included; the generator's validation and the existence check keep the output sound.
 */
export function createV2SnapshotLoader({ languages, apps }: V2SnapshotLoaderDeps): V2SnapshotLoader {
  return async ({ revision, publishedAt }) => {
    const rows = await languages.findAll();
    const lists = await apps.buildAll(rows.map((row) => row.code));
    return {
      revision,
      publishedAt,
      languages: rows.map((language, i) => {
        const list = lists[i];
        if (list === undefined) throw new Error(`No app list was built for the language "${language.code}"`);
        return { language, apps: list };
      }),
    };
  };
}
