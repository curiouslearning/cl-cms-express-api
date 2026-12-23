// Matching a gameplay document's references in another language's library (Git Issue #55, R-57), for the apps
// feature's language versions (a port wired in src/app.ts). The match is the library's own identity, the stable key:
// a target item matches when it has the source item's type and key slug. Sounds have no key: they match through their
// letter and phoneme. A key with a collision suffix (`-2`, `-3`, … given by creation order) on either side, or a slug
// several target items share, is never matched by itself: it needs the caller's choice among the candidates.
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

/** A target item a caller may choose, with its text (a sound: its letter and phoneme). */
export interface MatchCandidate {
  id: string;
  label: string;
}

/**
 * One reference in the target language: filled (matched by key, or chosen by the caller) with both texts; missing,
 * with the source item's text (null when the source is unknown); or needing a choice among candidates.
 */
export type ReferenceMatch =
  | { id: string; label: string | null; targetLabel: string | null; chosen: boolean }
  | { missing: true; label: string | null }
  | { choose: true; label: string; candidates: MatchCandidate[] };

/** Live registry rows of one language, by id and by type and slug without its collision suffix. */
interface Registry {
  byId: Map<string, LibraryAssetRecord>;
  byBase: Map<string, LibraryAssetRecord[]>;
}

/** A collision suffix: `-2`, `-3`, … (`candidateKey` never gives `-1`). */
const SUFFIX = /-(?:[2-9]|[1-9]\d+)$/u;

/** The slug of a row's key (`cat-2` for `en.word.cat-2`); undefined when the key is not of its language and type. */
const slugOf = (row: LibraryAssetRecord): string | undefined => {
  const prefix = `${row.languageCode}.${row.assetType}.`;
  return row.key.startsWith(prefix) ? row.key.slice(prefix.length) : undefined;
};
const baseKey = (type: string, slug: string): string => `${type}.${slug.replace(SUFFIX, '')}`;

// Retired rows are dropped in memory, as the library's read service does (a live-only query is a follow-up).
const registryOf = async (repository: Pick<LibraryRepository, 'listAssets'>, languageCode: string): Promise<Registry> => {
  const live = (await repository.listAssets(languageCode)).filter((row) => row.retiredAt === null);
  const byBase = new Map<string, LibraryAssetRecord[]>();
  for (const row of live) {
    const slug = slugOf(row);
    if (slug === undefined) continue;
    const key = baseKey(row.assetType, slug);
    byBase.set(key, [...(byBase.get(key) ?? []), row]);
  }
  for (const rows of byBase.values()) rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { byId: new Map(live.map((row) => [row.id, row])), byBase };
};

/** The live letters of a registry. */
const lettersOf = (registry: Registry): string[] => [...registry.byId.values()].filter((row) => row.assetType === 'grapheme').map((row) => row.id);

/** A phoneme's text without the slashes it may be written between (`/k/` → `k`). */
const bare = (text: string): string => text.replace(/^\/+|\/+$/gu, '');

/** The source row of a reference, its target candidates (same type and slug base) and the one taken by itself. */
interface Lookup {
  from?: LibraryAssetRecord;
  candidates: LibraryAssetRecord[];
  to?: LibraryAssetRecord;
}

/**
 * Matches references of language `from` in language `to`, keyed `type:id`; `choices` (keyed the same) are taken as
 * given. Each language's live registry is read once and, when a sound is referenced, each language's sounds once (by
 * its live letters).
 */
export const matchReferencesByKey =
  (repository: Pick<LibraryRepository, 'listAssets'>, sounds: SoundsPort) =>
  async (
    from: string,
    to: string,
    refs: readonly { type: MatchedKind; id: string }[],
    choices: ReadonlyMap<string, string> = new Map(),
  ): Promise<Map<string, ReferenceMatch>> => {
    const out = new Map<string, ReferenceMatch>();
    if (refs.length === 0) return out;
    const [source, target] = await Promise.all([registryOf(repository, from), registryOf(repository, to)]);
    const [sourceSounds, targetSounds] = refs.some((ref) => ref.type === 'sound')
      ? await Promise.all([sounds.ofGraphemes(lettersOf(source)), sounds.ofGraphemes(lettersOf(target))])
      : [[], []];
    const sourceSound = new Map(sourceSounds.map((s) => [s.id, s]));
    const targetSound = new Map(targetSounds.map((s) => [s.id, s]));

    const lookup = (type: string, id: string): Lookup => {
      const row = source.byId.get(id);
      if (row?.assetType !== type) return { candidates: [] };
      const slug = slugOf(row);
      if (slug === undefined) return { from: row, candidates: [] };
      const candidates = target.byBase.get(baseKey(type, slug)) ?? [];
      const [only] = candidates;
      const taken = !SUFFIX.test(slug) && candidates.length === 1 && only !== undefined && slugOf(only) === slug ? only : undefined;
      return taken ? { from: row, candidates, to: taken } : { from: row, candidates };
    };

    /** A sound's text: its letter and its phoneme between slashes. */
    const said = (letter: LibraryAssetRecord, phoneme: LibraryAssetRecord): string => `${letter.text} /${bare(phoneme.text)}/`;
    const soundLabel = (registry: Registry, sound: SoundRow | undefined): string | null => {
      const letter = sound && registry.byId.get(sound.graphemeId);
      const phoneme = sound && registry.byId.get(sound.phonemeId);
      return letter && phoneme ? said(letter, phoneme) : null;
    };
    const textOf = (type: string, id: string, registry: Registry, soundsById: Map<string, SoundRow>): string | null =>
      type === 'sound' ? soundLabel(registry, soundsById.get(id)) : (registry.byId.get(id)?.text ?? null);

    const matchSound = (id: string): ReferenceMatch => {
      const sound = sourceSound.get(id);
      const letter = sound ? lookup('grapheme', sound.graphemeId) : undefined;
      const phoneme = sound ? lookup('phoneme', sound.phonemeId) : undefined;
      if (!letter?.from || !phoneme?.from) return { missing: true, label: null };
      const label = said(letter.from, phoneme.from);
      const letters = new Set(letter.candidates.map((row) => row.id));
      const phonemes = new Set(phoneme.candidates.map((row) => row.id));
      const candidates = targetSounds.filter((s) => letters.has(s.graphemeId) && phonemes.has(s.phonemeId));
      const toLetter = letter.to;
      const toPhoneme = phoneme.to;
      if (toLetter && toPhoneme) {
        const found = candidates.find((s) => s.graphemeId === toLetter.id && s.phonemeId === toPhoneme.id);
        if (found) return { id: found.id, label, targetLabel: soundLabel(target, found), chosen: false };
        return { missing: true, label };
      }
      if (candidates.length === 0) return { missing: true, label };
      const keyed = candidates.map((s) => ({ s, key: `${target.byId.get(s.graphemeId)?.key ?? ''} ${target.byId.get(s.phonemeId)?.key ?? ''}` }));
      keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      return { choose: true, label, candidates: keyed.map(({ s }) => ({ id: s.id, label: soundLabel(target, s) ?? '' })) };
    };

    const matchPlain = (type: string, id: string): ReferenceMatch => {
      const { from: row, candidates, to: match } = lookup(type, id);
      if (!row) return { missing: true, label: null };
      if (match) return { id: match.id, label: row.text, targetLabel: match.text, chosen: false };
      if (candidates.length === 0) return { missing: true, label: row.text };
      return { choose: true, label: row.text, candidates: candidates.map((c) => ({ id: c.id, label: c.text })) };
    };

    for (const { type, id } of refs) {
      const key = `${type}:${id}`;
      if (out.has(key)) continue;
      const chosen = choices.get(key);
      if (chosen !== undefined) {
        out.set(key, { id: chosen, label: textOf(type, id, source, sourceSound), targetLabel: textOf(type, chosen, target, targetSound), chosen: true });
        continue;
      }
      out.set(key, type === 'sound' ? matchSound(id) : matchPlain(type, id));
    }
    return out;
  };
