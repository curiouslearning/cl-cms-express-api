import { resolveEntry, type ResolveContext } from './manifests.resolve';
import type { ManifestEntry } from './manifests.types';

const tileKey = (e: Pick<ManifestEntry, 'engineSlug' | 'bookSlug' | 'langCode'>): string =>
  `${e.engineSlug}|${e.bookSlug}|${e.langCode}`;

const byTile = (a: ManifestEntry, b: ManifestEntry): number =>
  a.engineSlug.localeCompare(b.engineSlug) || a.bookSlug.localeCompare(b.bookSlug) || a.langCode.localeCompare(b.langCode);

const developmentEntry = (engineSlug: string, bookSlug: string, langCode: string): ManifestEntry => ({
  engineSlug,
  bookSlug,
  langCode,
  channel: 'development',
  pinnedVersion: null,
  title: null,
  userType: null,
  cacheable: true,
});

/**
 * What the protected all-development manifest should list (POC `reconcileAllDevelopmentManifest`):
 * every playable tile (a distinct engine/book/language of a language pack) whose development stack
 * is valid and complete and has at least one pack still in development. Sorted by tile.
 */
export function allDevelopmentEntries(ctx: ResolveContext): ManifestEntry[] {
  const tiles = new Map<string, ManifestEntry>();
  for (const item of ctx.items) {
    if (item.kind !== 'lang') continue;
    const entry = developmentEntry(item.engineSlug, item.bookSlug, item.langCode);
    tiles.set(tileKey(entry), entry);
  }
  return [...tiles.values()]
    .filter((entry) => {
      const resolved = resolveEntry(ctx, entry);
      return (
        resolved.valid &&
        resolved.packs.length > 0 &&
        resolved.packs.every((pack) => pack.itemId !== '') &&
        resolved.packs.some((pack) => pack.status === 'development')
      );
    })
    .sort(byTile);
}

/** True when two entry lists name the same tiles with the same settings, in any order. */
export function sameEntries(a: ManifestEntry[], b: ManifestEntry[]): boolean {
  const canonical = (list: ManifestEntry[]): string => JSON.stringify([...list].sort(byTile));
  return canonical(a) === canonical(b);
}
