import type { LanguageAppList, LanguageAppsBuilder } from '@/features/language-apps';
import type { AppAssetUse } from '@/features/language-assets';
import type { LanguagesRepository } from '@/features/languages';
import type { V2LanguageAsset } from '@/features/v2-format';
import { isPublishableLanguage, type V2Snapshot, type V2SnapshotLanguage } from '@/features/v2-publish';
import type { Logger } from '@/shared/http/logging';

/** What the asset step answers for one language: its set, and each app's check status (CLT-130). */
export interface LanguageAssetsAnswer {
  assets: readonly V2LanguageAsset[];
  apps: readonly { appId: string; status: string; message: string | null }[];
  /** What each app uses (Git Issue #58), without the apps whose check could not run. */
  uses: readonly AppAssetUse[];
}

export interface V2SnapshotLoaderDeps {
  languages: Pick<LanguagesRepository, 'findAll'>;
  /** The spec 029 builder: one load for every language, one assemble each. */
  apps: Pick<LanguageAppsBuilder, 'buildAll'>;
  /**
   * CLT-130: the asset set of an app list that will be published, and where to say what went wrong. It informs only:
   * whatever fails here leaves that language's file without `assets` and never stops the publish (CLT-129 D18).
   * Without it, the language files have no `assets`.
   */
  assets?: {
    forList: (list: LanguageAppList) => Promise<LanguageAssetsAnswer>;
    logger: Pick<Logger, 'warn'>;
  };
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** One language of a loaded snapshot, with what each app uses (Git Issue #58): for the revision's record, not for a file. */
export interface LoadedLanguage extends V2SnapshotLanguage {
  uses?: readonly AppAssetUse[];
}
export interface LoadedSnapshot extends V2Snapshot {
  languages: readonly LoadedLanguage[];
}

/** What one publish is generated from: the revision, its publish time, and every language with its app list. */
export type V2SnapshotLoader = (meta: { revision: number; publishedAt: string }) => Promise<LoadedSnapshot>;

/**
 * Reads the current CMS data for the generator (spec 032 research R4). The reads are not one transaction: an edit made
 * meanwhile may or may not be included; the generator's validation and the existence check keep the output sound.
 */
/**
 * One language with its asset set (CLT-130). An app whose check couldn't run is logged (its items are then missing
 * from the set). If the set can't be worked out at all, the language is published without `assets`, and that is
 * logged: the field is optional, and the check informs only.
 */
async function withAssets(
  entry: V2SnapshotLanguage,
  list: LanguageAppList,
  { forList, logger }: NonNullable<V2SnapshotLoaderDeps['assets']>,
): Promise<LoadedLanguage> {
  const langCode = entry.language.code;
  let answer: LanguageAssetsAnswer;
  try {
    answer = await forList(list);
  } catch (error: unknown) {
    logger.warn("a language's asset set could not be worked out, so its file is published without it", { langCode, error: messageOf(error) });
    return entry;
  }
  for (const app of answer.apps) {
    if (app.status === 'check-failed') {
      logger.warn("an app's asset check could not run, so its items are missing from the asset set", {
        langCode,
        appId: app.appId,
        error: app.message ?? '',
      });
    }
  }
  return { ...entry, assets: answer.assets, uses: answer.uses };
}

export function createV2SnapshotLoader({ languages, apps, assets }: V2SnapshotLoaderDeps): V2SnapshotLoader {
  return async ({ revision, publishedAt }) => {
    const rows = await languages.findAll();
    const lists = await apps.buildAll(rows.map((row) => row.code));
    const entries: LoadedLanguage[] = [];
    // One language at a time, so the asset checks don't all read the library at once.
    for (const [i, language] of rows.entries()) {
      const list = lists[i];
      if (list === undefined) throw new Error(`No app list was built for the language "${language.code}"`);
      const entry: V2SnapshotLanguage = { language, apps: list };
      // Only a language that will be published gets its asset set: the others have no file to put it in.
      entries.push(assets === undefined || !isPublishableLanguage(entry) ? entry : await withAssets(entry, list, assets));
    }
    return { revision, publishedAt, languages: entries };
  };
}
