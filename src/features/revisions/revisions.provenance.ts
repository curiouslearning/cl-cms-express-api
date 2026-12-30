import type { AssetProvenance } from '@/features/library';
import type { V2LanguageFile } from '@/features/v2-format';
import type { RevisionsRepository } from './revisions.repository';

const LANGUAGE_FILE = /^static\/v2\/languages\/[^/]+\.json$/;

/** One language a revision shipped a pack version in (Git Issue #58, R-66). */
export interface ShippedLanguage {
  langCode: string;
  /** The apps that use the version there, in the file's order. */
  apps: string[];
  /** What those apps were made from; null when it was not recorded for each of them. */
  record: { snapshotId: string | null; assets: AssetProvenance[] } | null;
}

/** The Publish or rollback that shipped a pack version. */
export interface ShippedVersion {
  revision: number;
  publishedAt: string;
  rollbackOf: number | null;
  /** Whether it is the live revision. */
  live: boolean;
  languages: ShippedLanguage[];
}

/**
 * Reads the newest published revision that lists a pack version (a content item id), or `revision` when it does;
 * undefined when none does.
 */
export function createShippedVersionReader(
  repository: Pick<RevisionsRepository, 'findShipping' | 'findLive'>,
): (itemId: string, revision?: number) => Promise<ShippedVersion | undefined> {
  return async (itemId, revision) => {
    const [row, live] = await Promise.all([repository.findShipping(itemId, revision), repository.findLive()]);
    if (row === undefined) return undefined;
    const recorded = new Map((row.provenance ?? []).map((one) => [one.langCode, one]));
    const languages = (row.files ?? [])
      .filter((file) => LANGUAGE_FILE.test(file.path))
      .flatMap((file): ShippedLanguage[] => {
        const { langCode, apps: all } = file.json as V2LanguageFile;
        const apps = all.filter((app) => app.packs.some((pack) => pack.id === itemId)).map((app) => app.id);
        if (apps.length === 0) return [];
        const found = recorded.get(langCode);
        const uses = found?.apps.filter((use) => apps.includes(use.appId)) ?? [];
        if (found === undefined || uses.length < apps.length) return [{ langCode, apps, record: null }];
        const keys = new Set(uses.flatMap((use) => use.keys));
        const assets = found.assets.filter((asset) => keys.has(asset.key));
        // Games that use no library asset were made from no snapshot, whatever the language's other games use.
        return [{ langCode, apps, record: { snapshotId: keys.size === 0 ? null : found.snapshotId, assets } }];
      });
    return { revision: row.number, publishedAt: (row.finishedAt ?? row.startedAt).toISOString(), rollbackOf: row.rollbackOf, live: live?.number === row.number, languages };
  };
}
