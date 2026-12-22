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

/** What the match needs of phonics' sounds (wired in src/app.ts from phonics' repository): the sounds of letters. */
export interface SoundsPort {
  ofGraphemes: (graphemeIds: readonly string[]) => Promise<SoundRow[]>;
}

/** The target item of one reference, or missing with the source item's text (null when the source is unknown). */
export type ReferenceMatch = { id: string } | { missing: true; label: string | null };

/** Live registry rows of one language, by id and by key. */
interface Registry {
  byId: Map<string, LibraryAssetRecord>;
  byKey: Map<string, LibraryAssetRecord>;
}

// Retired rows are dropped in memory, as the library's read service does (a live-only query is a follow-up).
const registryOf = async (repository: Pick<LibraryRepository, 'listAssets'>, languageCode: string): Promise<Registry> => {
  const live = (await repository.listAssets(languageCode)).filter((row) => row.retiredAt === null);
  return { byId: new Map(live.map((row) => [row.id, row])), byKey: new Map(live.map((row) => [row.key, row])) };
};

/** The live letters of a registry. */
const lettersOf = (registry: Registry): string[] => [...registry.byId.values()].filter((row) => row.assetType === 'grapheme').map((row) => row.id);

/** A phoneme's text without the slashes it may be written between (`/k/` → `k`). */
const bare = (text: string): string => text.replace(/^\/+|\/+$/gu, '');

/**
 * Matches references of language `from` in language `to`, keyed `type:id`. Each language's live registry is read
 * once and, when a sound is referenced, each language's sounds once (by its live letters).
 */
export const matchReferencesByKey =
  (repository: Pick<LibraryRepository, 'listAssets'>, sounds: SoundsPort) =>
  async (from: string, to: string, refs: readonly { type: MatchedKind; id: string }[]): Promise<Map<string, ReferenceMatch>> => {
    const out = new Map<string, ReferenceMatch>();
    if (refs.length === 0) return out;
    const [source, target] = await Promise.all([registryOf(repository, from), registryOf(repository, to)]);
    const [sourceSounds, targetSounds] = refs.some((ref) => ref.type === 'sound')
      ? await Promise.all([sounds.ofGraphemes(lettersOf(source)), sounds.ofGraphemes(lettersOf(target))])
      : [[], []];
    const soundById = new Map(sourceSounds.map((s) => [s.id, s]));

    /** The source row of a type and its target row of the same slug (undefined when there is none). */
    const pair = (type: string, id: string): { from?: LibraryAssetRecord; to?: LibraryAssetRecord | undefined } => {
      const row = source.byId.get(id);
      if (row?.assetType !== type) return {};
      const prefix = `${from}.${type}.`;
      if (!row.key.startsWith(prefix)) return { from: row };
      return { from: row, to: target.byKey.get(`${to}.${type}.${row.key.slice(prefix.length)}`) };
    };

    const matchSound = (id: string): ReferenceMatch => {
      const sound = soundById.get(id);
      const letter = sound && pair('grapheme', sound.graphemeId);
      const phoneme = sound && pair('phoneme', sound.phonemeId);
      if (!letter?.from || !phoneme?.from) return { missing: true, label: null };
      const label = `${letter.from.text} /${bare(phoneme.from.text)}/`;
      const targetLetter = letter.to;
      const targetPhoneme = phoneme.to;
      if (!targetLetter || !targetPhoneme) return { missing: true, label };
      const found = targetSounds.find((s) => s.graphemeId === targetLetter.id && s.phonemeId === targetPhoneme.id);
      return found ? { id: found.id } : { missing: true, label };
    };

    for (const { type, id } of refs) {
      const key = `${type}:${id}`;
      if (out.has(key)) continue;
      if (type === 'sound') {
        out.set(key, matchSound(id));
        continue;
      }
      const { from: row, to: match } = pair(type, id);
      out.set(key, match ? { id: match.id } : { missing: true, label: row?.text ?? null });
    }
    return out;
  };
