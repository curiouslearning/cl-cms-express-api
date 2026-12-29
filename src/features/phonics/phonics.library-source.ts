// What the language library (spec 019) reads from phonics: graphemes, phonemes and words as library assets, with
// audio state, pronunciation and the reference targets "used by" follows. Read-only; the library feature declares the
// same shapes as its source port and `src/app.ts` wires this in.
import { totalFiles, type FileBytes } from '@/shared/data/file-bytes';
import type { GraphemeRecord, PhonemeRecord, PhonicsRepository, SoundRecord, WordSegmentRecord } from './phonics.repository';
import { bySortOrder } from './phonics.repository';

export type LibrarySourceType = 'grapheme' | 'phoneme' | 'word';

export interface LibrarySourceTarget {
  type: 'grapheme' | 'word' | 'sound';
  id: string;
}

export interface LibrarySourceAsset {
  id: string;
  type: LibrarySourceType;
  languageCode: string;
  text: string;
  gloss: string | null;
  tags: string[];
  /** Word: its segments' phoneme IPA (label when none) joined by single spaces; phoneme: its IPA; null otherwise. */
  pronunciation: string | null;
  /** Graphemes only: a value that changes with the picture's file; null when there is none. */
  picture?: string | null;
  audioState: 'linked' | 'missing';
  audioUrl: string | null;
  /** Graphemes only. */
  soundsWithAudio: number | null;
  soundsTotal: number | null;
  /** The reference targets that count as a use of this asset (research R6). */
  targets: LibrarySourceTarget[];
  /** Its stored files (CLT-130): a grapheme's image and its sounds' audio, a word's audio; a phoneme has none. */
  files: FileBytes;
}

export interface LibrarySourceSound {
  id: string;
  graphemeId: string;
  graphemeText: string;
  phoneme: { id: string; label: string; ipa: string | null };
  hasAudio: boolean;
  audioUrl: string | null;
  sortOrder: number;
}

export type LibrarySourceDetail =
  | { type: 'grapheme'; notes: string; hasImage: boolean; sounds: LibrarySourceSound[] }
  | { type: 'phoneme'; ipa: string | null; sounds: LibrarySourceSound[] }
  | { type: 'word'; segments: { position: number; sound: LibrarySourceSound }[] };

export interface LibrarySourceItem {
  asset: LibrarySourceAsset;
  detail: LibrarySourceDetail;
}

export interface PhonicsLibrarySource {
  /** Every grapheme, phoneme and word of a language, with the detail of each. */
  list: (languageCode: string) => Promise<LibrarySourceItem[]>;
  /** One asset by id (undefined when it is none of the three). */
  find: (id: string) => Promise<LibrarySourceItem | undefined>;
}

const soundAudioPath = (graphemeId: string, soundId: string): string => `/api/graphemes/${graphemeId}/sounds/${soundId}/audio`;

/** The library's read view of phonics (spec 019 R4, R5, R7). */
export function phonicsLibrarySource(repository: PhonicsRepository): PhonicsLibrarySource {
  const load = async (languageCode: string) => {
    const graphemes = await repository.listGraphemes(languageCode);
    const phonemes = await repository.listPhonemes(languageCode);
    const sounds = await repository.listSounds(graphemes.map((g) => g.id));
    const words = await repository.listWords(languageCode);
    const segments = await repository.listSegments(words.map((w) => w.id));
    return { graphemes, phonemes, sounds, words, segments };
  };

  const build = (data: Awaited<ReturnType<typeof load>>): LibrarySourceItem[] => {
    const graphemeById = new Map<string, GraphemeRecord>(data.graphemes.map((g) => [g.id, g]));
    const phonemeById = new Map<string, PhonemeRecord>(data.phonemes.map((p) => [p.id, p]));
    const soundById = new Map<string, SoundRecord>(data.sounds.map((s) => [s.id, s]));
    const view = (sound: SoundRecord): LibrarySourceSound => {
      const phoneme = phonemeById.get(sound.phonemeId);
      return {
        id: sound.id,
        graphemeId: sound.graphemeId,
        graphemeText: graphemeById.get(sound.graphemeId)?.text ?? '',
        phoneme: { id: sound.phonemeId, label: phoneme?.label ?? '', ipa: phoneme?.ipa ?? null },
        hasAudio: sound.audioKey !== null,
        audioUrl: sound.audioKey === null ? null : soundAudioPath(sound.graphemeId, sound.id),
        sortOrder: sound.sortOrder,
      };
    };
    // Grouped once per build (not filtered per asset): a language's lists stay linear in their size.
    const group = <T, K>(rows: readonly T[], keyOf: (row: T) => K, order: (a: T, b: T) => number): Map<K, T[]> => {
      const groups = new Map<K, T[]>();
      for (const row of rows) {
        const key = keyOf(row);
        const members = groups.get(key);
        if (members) members.push(row);
        else groups.set(key, [row]);
      }
      for (const rowsOfKey of groups.values()) rowsOfKey.sort(order);
      return groups;
    };
    const soundsByGrapheme = group(data.sounds, (s) => s.graphemeId, bySortOrder);
    const soundsByPhoneme = group(data.sounds, (s) => s.phonemeId, bySortOrder);
    const segmentsByWord = group(data.segments, (s) => s.wordId, (a, b) => a.position - b.position);
    const soundsOf = (graphemeId: string): SoundRecord[] => soundsByGrapheme.get(graphemeId) ?? [];
    const items: LibrarySourceItem[] = [];

    for (const grapheme of data.graphemes) {
      const own = soundsOf(grapheme.id);
      const withAudio = own.filter((s) => s.audioKey !== null).length;
      items.push({
        asset: {
          id: grapheme.id,
          type: 'grapheme',
          languageCode: grapheme.languageCode,
          text: grapheme.text,
          gloss: null,
          tags: [],
          pronunciation: null,
          // The key stands in for a picture stored before fingerprints existed: a replacement has one.
          picture: grapheme.imageKey === null ? null : (grapheme.imageFingerprint ?? grapheme.imageKey),
          audioState: own.length > 0 && withAudio === own.length ? 'linked' : 'missing',
          audioUrl: null,
          soundsWithAudio: withAudio,
          soundsTotal: own.length,
          targets: [{ type: 'grapheme', id: grapheme.id }, ...own.map((s): LibrarySourceTarget => ({ type: 'sound', id: s.id }))],
          files: totalFiles([{ key: grapheme.imageKey, bytes: grapheme.imageBytes }, ...own.map((s) => ({ key: s.audioKey, bytes: s.audioBytes }))]),
        },
        detail: { type: 'grapheme', notes: grapheme.notes, hasImage: grapheme.imageKey !== null, sounds: own.map(view) },
      });
    }

    for (const phoneme of data.phonemes) {
      const using = soundsByPhoneme.get(phoneme.id) ?? [];
      items.push({
        asset: {
          id: phoneme.id,
          type: 'phoneme',
          languageCode: phoneme.languageCode,
          text: phoneme.label,
          gloss: null,
          tags: [],
          pronunciation: phoneme.ipa,
          audioState: using.some((s) => s.audioKey !== null) ? 'linked' : 'missing',
          audioUrl: null,
          soundsWithAudio: null,
          soundsTotal: null,
          targets: using.map((s): LibrarySourceTarget => ({ type: 'sound', id: s.id })),
          // A phoneme has no file of its own: its recordings belong to the sounds (PIN P10).
          files: totalFiles([]),
        },
        detail: { type: 'phoneme', ipa: phoneme.ipa, sounds: using.map(view) },
      });
    }

    const segmentsOf = (wordId: string): WordSegmentRecord[] => segmentsByWord.get(wordId) ?? [];
    for (const word of data.words) {
      const own = segmentsOf(word.id);
      const sounds = own.map((segment) => soundById.get(segment.soundId));
      const pronunciation =
        own.length === 0
          ? null
          : sounds
              .map((sound) => {
                const phoneme = sound ? phonemeById.get(sound.phonemeId) : undefined;
                return phoneme ? (phoneme.ipa ?? phoneme.label) : '';
              })
              .join(' ');
      items.push({
        asset: {
          id: word.id,
          type: 'word',
          languageCode: word.languageCode,
          text: word.text,
          gloss: word.gloss,
          tags: word.tags ?? [],
          pronunciation,
          audioState: word.audioKey === null ? 'missing' : 'linked',
          audioUrl: word.audioKey === null ? null : `/api/words/${word.id}/audio`,
          soundsWithAudio: null,
          soundsTotal: null,
          targets: [{ type: 'word', id: word.id }],
          files: totalFiles([{ key: word.audioKey, bytes: word.audioBytes }]),
        },
        detail: {
          type: 'word',
          segments: own.flatMap((segment) => {
            const sound = soundById.get(segment.soundId);
            return sound ? [{ position: segment.position, sound: view(sound) }] : [];
          }),
        },
      });
    }
    return items;
  };

  /** The rows a word or a letter shows of these sounds: their letters and phonemes. */
  const shownBy = async (sounds: readonly SoundRecord[]) => {
    const graphemes = await Promise.all([...new Set(sounds.map((s) => s.graphemeId))].map((id) => repository.findGrapheme(id)));
    const phonemes = await Promise.all([...new Set(sounds.map((s) => s.phonemeId))].map((id) => repository.findPhoneme(id)));
    return { graphemes: graphemes.filter((row) => row !== undefined), phonemes: phonemes.filter((row) => row !== undefined) };
  };

  /** What `build` needs of one asset, without the rest of its language: only a phoneme reads the letters, for the sounds that use it. */
  const loadOne = async (id: string): Promise<Awaited<ReturnType<typeof load>> | undefined> => {
    const grapheme = await repository.findGrapheme(id);
    if (grapheme) {
      const sounds = await repository.listSounds([id]);
      return { graphemes: [grapheme], phonemes: (await shownBy(sounds)).phonemes, sounds, words: [], segments: [] };
    }
    const phoneme = await repository.findPhoneme(id);
    if (phoneme) {
      const graphemes = await repository.listGraphemes(phoneme.languageCode);
      return { graphemes, phonemes: [phoneme], sounds: await repository.listSounds(graphemes.map((g) => g.id)), words: [], segments: [] };
    }
    const word = await repository.findWord(id);
    if (!word) return undefined;
    const segments = await repository.listSegments([id]);
    const sounds = (await Promise.all([...new Set(segments.map((s) => s.soundId))].map((soundId) => repository.findSound(soundId)))).filter((row) => row !== undefined);
    return { ...(await shownBy(sounds)), sounds, words: [word], segments };
  };

  return {
    list: async (languageCode) => build(await load(languageCode)),
    find: async (id) => {
      const data = await loadOne(id);
      return data && build(data).find((item) => item.asset.id === id);
    },
  };
}
