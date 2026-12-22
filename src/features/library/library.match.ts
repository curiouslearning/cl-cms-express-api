// Matching a gameplay document's references in another language's library (Git Issue #55, R-57), for the apps
// feature's language versions (a port wired in src/app.ts). The match is the library's own identity, the stable key:
// a target item matches when it has the source item's type and key slug. Sounds have no key: they match through their
// letter and phoneme.
import type { LibraryAssetRecord, LibraryRepository } from './library.repository';

/** The reference kinds of gameplay documents (the apps feature's `REFERENCE_KINDS`). */
export type MatchedKind = 'grapheme' | 'word' | 'sound' | 'syllable' | 'sentence';

/** A letter's sound: which letter and which phoneme (phonics' rows). */
export interface SoundRow {
  id: string;
  graphemeId: string;
  phonemeId: string;
}

/** What the match needs of phonics' sounds (wired in src/app.ts from phonics' repository). */
export interface SoundsPort {
  find: (id: string) => Promise<SoundRow | undefined>;
  ofGraphemes: (graphemeIds: readonly string[]) => Promise<SoundRow[]>;
}

/** The target item of one reference, or missing with the source item's text (null when the source is unknown). */
export type ReferenceMatch = { id: string } | { missing: true; label: string | null };

/** Live registry rows of one language, by id and by key. */
interface Registry {
  byId: Map<string, LibraryAssetRecord>;
  byKey: Map<string, LibraryAssetRecord>;
}

const registryOf = async (repository: Pick<LibraryRepository, 'listAssets'>, languageCode: string): Promise<Registry> => {
  const live = (await repository.listAssets(languageCode)).filter((row) => row.retiredAt === null);
  return { byId: new Map(live.map((row) => [row.id, row])), byKey: new Map(live.map((row) => [row.key, row])) };
};

/**
 * Matches references of language `from` in language `to`, keyed `type:id`: each language's live registry is read
 * once. A sound reads its row and its target letter's sounds through the port.
 */
export const matchReferencesByKey =
  (repository: Pick<LibraryRepository, 'listAssets'>, sounds: SoundsPort) =>
  async (from: string, to: string, refs: readonly { type: MatchedKind; id: string }[]): Promise<Map<string, ReferenceMatch>> => {
    const out = new Map<string, ReferenceMatch>();
    if (refs.length === 0) return out;
    const [source, target] = await Promise.all([registryOf(repository, from), registryOf(repository, to)]);

    /** The source row of a type and its target row of the same slug (undefined when there is none). */
    const pair = (type: string, id: string): { from?: LibraryAssetRecord; to?: LibraryAssetRecord | undefined } => {
      const row = source.byId.get(id);
      if (row?.assetType !== type) return {};
      const prefix = `${from}.${type}.`;
      if (!row.key.startsWith(prefix)) return { from: row };
      return { from: row, to: target.byKey.get(`${to}.${type}.${row.key.slice(prefix.length)}`) };
    };

    const matchSound = async (id: string): Promise<ReferenceMatch> => {
      const sound = await sounds.find(id);
      const letter = sound && pair('grapheme', sound.graphemeId);
      const phoneme = sound && pair('phoneme', sound.phonemeId);
      if (!letter?.from || !phoneme?.from) return { missing: true, label: null };
      const label = `${letter.from.text} /${phoneme.from.text}/`;
      const targetLetter = letter.to;
      const targetPhoneme = phoneme.to;
      if (!targetLetter || !targetPhoneme) return { missing: true, label };
      const found = (await sounds.ofGraphemes([targetLetter.id])).find((s) => s.phonemeId === targetPhoneme.id);
      return found ? { id: found.id } : { missing: true, label };
    };

    for (const { type, id } of refs) {
      const key = `${type}:${id}`;
      if (out.has(key)) continue;
      if (type === 'sound') {
        out.set(key, await matchSound(id));
        continue;
      }
      const { from: row, to: match } = pair(type, id);
      out.set(key, match ? { id: match.id } : { missing: true, label: row?.text ?? null });
    }
    return out;
  };
