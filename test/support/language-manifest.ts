import type { GameManifestsRepository } from '@/features/game-manifests';

/**
 * #124: a language manifest as the Apps tab scenarios check it: each game in position order, as its key followed by its
 * title and "off" when it has them (`ftm (Feed, off)`), and who changed it last.
 */
export async function storedLanguageManifest(repository: GameManifestsRepository, code: string): Promise<{ games: string[]; by: string }> {
  const manifest = await repository.findLanguageManifest(code);
  if (!manifest) throw new Error(`"${code}" has no language manifest`);
  const games = (await repository.findEntries([manifest.id])).map((entry) => {
    const notes = [...(entry.title === null ? [] : [entry.title]), ...(entry.enabled ? [] : ['off'])];
    return notes.length === 0 ? entry.appKey : `${entry.appKey} (${notes.join(', ')})`;
  });
  return { games, by: manifest.updatedBy };
}
