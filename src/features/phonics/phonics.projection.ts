// The public projections of graphemes, words and sounds that resolved content documents carry (spec 017, contract
// §6.1–§6.3), for the apps feature's references (a port wired in src/app.ts).
import type { GraphemeRecord, PhonemeRecord, PhonicsRepository, SoundRecord, WordRecord } from './phonics.repository';
import { PUBLIC_GRAPHEME_AUDIO_PATH, soundAudioUrlOf, wordAudioUrlOf } from './phonics.service';

export type ReferenceType = 'grapheme' | 'word' | 'sound';

/** A reference in an authoring document. */
export interface ReferenceTarget {
  type: ReferenceType;
  id: string;
}

export interface PublicPhoneme {
  label: string;
  ipa: string | null;
}

/** A sound inside a grapheme or a word (schema `cms-grapheme-sound`). */
export interface PublicGraphemeSound {
  id: string;
  phoneme: PublicPhoneme;
  audioUrl: string | null;
}

export interface PublicGrapheme {
  type: 'grapheme';
  id: string;
  text: string;
  imageUrl: string | null;
  sounds: PublicGraphemeSound[];
}

export interface PublicWord {
  type: 'word';
  id: string;
  text: string;
  audioUrl: string | null;
  segments: { grapheme: { id: string; text: string }; sound: PublicGraphemeSound }[];
}

export interface PublicSound {
  type: 'sound';
  id: string;
  phoneme: PublicPhoneme;
  audioUrl: string | null;
  grapheme: { id: string; text: string };
}

export type PublicProjection = PublicGrapheme | PublicWord | PublicSound;

/** What a reference resolves to: its projection, or why it cannot be used in the language. */
export type Projected = { projection: PublicProjection } | { problem: 'not-found' | 'wrong-language' };

/** The key of a reference in a projection map. */
export const referenceKey = ({ type, id }: ReferenceTarget): string => `${type}:${id}`;

export const graphemeImageUrlOf = (base: string, graphemeId: string): string => `${base}${PUBLIC_GRAPHEME_AUDIO_PATH}/${graphemeId}/image`;

/** One language's phonics, read once. */
interface LanguagePhonics {
  graphemes: Map<string, GraphemeRecord>;
  phonemes: Map<string, PhonemeRecord>;
  /** By grapheme, in sort order. */
  soundsOf: Map<string, SoundRecord[]>;
  sounds: Map<string, SoundRecord>;
  words: Map<string, WordRecord>;
  /** Sound ids per word, in word order. */
  segmentsOf: Map<string, string[]>;
}

async function readLanguage(repository: PhonicsRepository, languageCode: string): Promise<LanguagePhonics> {
  const graphemeRows = await repository.listGraphemes(languageCode);
  const wordRows = await repository.listWords(languageCode);
  const soundRows = await repository.listSounds(graphemeRows.map((g) => g.id));
  const phonemes = new Map((await repository.listPhonemes(languageCode)).map((p) => [p.id, p]));
  const soundsOf = new Map<string, SoundRecord[]>();
  for (const sound of soundRows) soundsOf.set(sound.graphemeId, [...(soundsOf.get(sound.graphemeId) ?? []), sound]);
  const segmentsOf = new Map<string, string[]>();
  for (const segment of await repository.listSegments(wordRows.map((w) => w.id))) {
    segmentsOf.set(segment.wordId, [...(segmentsOf.get(segment.wordId) ?? []), segment.soundId]);
  }
  return {
    graphemes: new Map(graphemeRows.map((g) => [g.id, g])),
    phonemes,
    soundsOf,
    sounds: new Map(soundRows.map((s) => [s.id, s])),
    words: new Map(wordRows.map((w) => [w.id, w])),
    segmentsOf,
  };
}

/**
 * Projects references in one language (contract §6.5 step 2): reads the language's graphemes, sounds, phonemes and
 * words once, and looks up only the ids it does not find, to tell a missing target from one of another language (a
 * sound's language is its grapheme's). URLs are absolute with `base` (an empty base gives origin-relative URLs, the
 * fingerprint form).
 */
export async function projectReferences(
  repository: PhonicsRepository,
  languageCode: string,
  refs: readonly ReferenceTarget[],
  base: string,
): Promise<Map<string, Projected>> {
  const out = new Map<string, Projected>();
  if (refs.length === 0) return out;
  const phonics = await readLanguage(repository, languageCode);

  const phoneme = (id: string): PublicPhoneme => {
    const row = phonics.phonemes.get(id);
    if (!row) throw new Error(`A sound refers to phoneme ${id}, which is not in "${languageCode}"`);
    return { label: row.label, ipa: row.ipa };
  };
  const graphemeSound = (sound: SoundRecord): PublicGraphemeSound => ({
    id: sound.id,
    phoneme: phoneme(sound.phonemeId),
    audioUrl: sound.audioKey === null ? null : soundAudioUrlOf(base, sound.graphemeId, sound.id),
  });
  const graphemeOf = (sound: SoundRecord): GraphemeRecord => {
    const grapheme = phonics.graphemes.get(sound.graphemeId);
    if (!grapheme) throw new Error(`Sound ${sound.id} has no grapheme in "${languageCode}"`);
    return grapheme;
  };

  const project = (ref: ReferenceTarget): PublicProjection | undefined => {
    if (ref.type === 'grapheme') {
      const row = phonics.graphemes.get(ref.id);
      if (!row) return undefined;
      return {
        type: 'grapheme',
        id: row.id,
        text: row.text,
        imageUrl: row.imageKey === null ? null : graphemeImageUrlOf(base, row.id),
        sounds: (phonics.soundsOf.get(row.id) ?? []).map(graphemeSound),
      };
    }
    if (ref.type === 'word') {
      const row = phonics.words.get(ref.id);
      if (!row) return undefined;
      return {
        type: 'word',
        id: row.id,
        text: row.text,
        audioUrl: row.audioKey === null ? null : wordAudioUrlOf(base, row.id),
        segments: (phonics.segmentsOf.get(row.id) ?? []).map((soundId) => {
          const sound = phonics.sounds.get(soundId);
          if (!sound) throw new Error(`Word ${row.id} refers to sound ${soundId}, which is not in "${languageCode}"`);
          const grapheme = graphemeOf(sound);
          return { grapheme: { id: grapheme.id, text: grapheme.text }, sound: graphemeSound(sound) };
        }),
      };
    }
    const sound = phonics.sounds.get(ref.id);
    if (!sound) return undefined;
    const grapheme = graphemeOf(sound);
    return { type: 'sound', ...graphemeSound(sound), grapheme: { id: grapheme.id, text: grapheme.text } };
  };

  /** Whether a target missing from the language exists in another one. */
  const elsewhere = async (ref: ReferenceTarget): Promise<boolean> => {
    if (ref.type === 'grapheme') return (await repository.findGrapheme(ref.id)) !== undefined;
    if (ref.type === 'word') return (await repository.findWord(ref.id)) !== undefined;
    const sound = await repository.findSound(ref.id);
    return sound !== undefined && (await repository.findGrapheme(sound.graphemeId)) !== undefined;
  };

  for (const ref of refs) {
    const key = referenceKey(ref);
    if (out.has(key)) continue;
    const projection = project(ref);
    out.set(key, projection ? { projection } : { problem: (await elsewhere(ref)) ? 'wrong-language' : 'not-found' });
  }
  return out;
}
