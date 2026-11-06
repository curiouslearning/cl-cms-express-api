import { phonicsFixtures } from './phonics.fixtures';
import {
  byLabel,
  byPosition,
  bySortOrder,
  byText,
  normalizeTags,
  type PhonicsRepository,
  type PhonicsSeed,
  type SoundRecord,
} from './phonics.repository';

const copy = <T>(value: T): T => structuredClone(value);

/**
 * In-memory phonics repository over a private copy of the seed. Each method runs within one tick, so every write is
 * atomic with the checks it makes (research R3).
 */
export interface MockPhonicsOptions {
  /** Whether a language exists (wired to the languages mock; default: every language). */
  languageExists?: (code: string) => Promise<boolean>;
  /** Serialises work per language with the languages mock (the mock's stand-in for row locks). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

export function createMockPhonicsRepository(
  seed: PhonicsSeed = phonicsFixtures(),
  { languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockPhonicsOptions = {},
): PhonicsRepository {
  const data = copy(seed);
  const graphemes = new Map(data.graphemes.map((row) => [row.id, row]));
  const phonemes = new Map(data.phonemes.map((row) => [row.id, row]));
  const sounds = new Map(data.sounds.map((row) => [row.id, row]));
  const words = new Map(data.words.map((row) => [row.id, row]));
  let segments = data.segments;

  const graphemeTextTaken = (languageCode: string, text: string, except?: string): boolean =>
    [...graphemes.values()].some((g) => g.languageCode === languageCode && g.text === text && g.id !== except);
  const phonemeLabelTaken = (languageCode: string, label: string, except?: string): boolean =>
    [...phonemes.values()].some((p) => p.languageCode === languageCode && p.label === label && p.id !== except);
  const soundPairTaken = (graphemeId: string, phonemeId: string, except?: string): boolean =>
    [...sounds.values()].some((s) => s.graphemeId === graphemeId && s.phonemeId === phonemeId && s.id !== except);
  const wordTextTaken = (languageCode: string, text: string, except?: string): boolean =>
    [...words.values()].some((w) => w.languageCode === languageCode && w.text === text && w.id !== except);
  const allSoundsExist = (soundIds: readonly string[]): boolean => soundIds.every((id) => sounds.has(id));
  const setSegments = (wordId: string, soundIds: readonly string[]): void => {
    segments = [
      ...segments.filter((segment) => segment.wordId !== wordId),
      ...soundIds.map((soundId, position) => ({ wordId, position, soundId })),
    ];
  };
  const soundUsed = (soundId: string): boolean => segments.some((segment) => segment.soundId === soundId);

  const languageRows = <T extends { languageCode: string }>(rows: Map<string, T>, languageCode: string): T[] =>
    [...rows.values()].filter((row) => row.languageCode === languageCode);

  return {
    listGraphemes: (languageCode) => Promise.resolve(copy(languageRows(graphemes, languageCode)).sort(byText)),
    findGrapheme: (id) => Promise.resolve(copy(graphemes.get(id))),
    findGraphemeByText: (languageCode, text) =>
      Promise.resolve(copy(languageRows(graphemes, languageCode).find((g) => g.text === text))),
    insertGrapheme: (row) =>
      lockLanguage(row.languageCode, async () => {
        if (!(await languageExists(row.languageCode))) return 'no-language';
        if (graphemes.has(row.id) || graphemeTextTaken(row.languageCode, row.text)) return 'taken';
        graphemes.set(row.id, copy(row));
        return copy(row);
      }),
    updateGrapheme: (id, patch) => {
      const row = graphemes.get(id);
      if (!row) return Promise.resolve('not-found');
      if (patch.text !== undefined && graphemeTextTaken(row.languageCode, patch.text, id)) return Promise.resolve('taken');
      Object.assign(row, copy(patch));
      return Promise.resolve(copy(row));
    },
    deleteGrapheme: (id) => {
      const grapheme = graphemes.get(id);
      if (!grapheme) return Promise.resolve('not-found');
      const own = [...sounds.values()].filter((s) => s.graphemeId === id);
      if (own.some((s) => soundUsed(s.id))) return Promise.resolve('in-use');
      for (const sound of own) sounds.delete(sound.id);
      graphemes.delete(id);
      return Promise.resolve({ grapheme: copy(grapheme), sounds: copy(own).sort(bySortOrder) });
    },

    listPhonemes: (languageCode) => Promise.resolve(copy(languageRows(phonemes, languageCode)).sort(byLabel)),
    findPhoneme: (id) => Promise.resolve(copy(phonemes.get(id))),
    findPhonemeByLabel: (languageCode, label) =>
      Promise.resolve(copy(languageRows(phonemes, languageCode).find((p) => p.label === label))),
    insertPhoneme: (row) =>
      lockLanguage(row.languageCode, async () => {
        if (!(await languageExists(row.languageCode))) return 'no-language';
        if (phonemes.has(row.id) || phonemeLabelTaken(row.languageCode, row.label)) return 'taken';
        phonemes.set(row.id, copy(row));
        return copy(row);
      }),
    updatePhoneme: (id, patch) => {
      const row = phonemes.get(id);
      if (!row) return Promise.resolve('not-found');
      if (patch.label !== undefined && phonemeLabelTaken(row.languageCode, patch.label, id)) return Promise.resolve('taken');
      Object.assign(row, copy(patch));
      return Promise.resolve(copy(row));
    },
    deletePhoneme: (id) => {
      const row = phonemes.get(id);
      if (!row) return Promise.resolve('not-found');
      if ([...sounds.values()].some((s) => s.phonemeId === id)) return Promise.resolve('in-use');
      phonemes.delete(id);
      return Promise.resolve(copy(row));
    },

    listSounds: (graphemeIds) => {
      const wanted = new Set(graphemeIds);
      return Promise.resolve(copy([...sounds.values()].filter((s) => wanted.has(s.graphemeId))).sort(bySortOrder));
    },
    findSound: (id) => Promise.resolve(copy(sounds.get(id))),
    insertSound: (row: SoundRecord) => {
      if (!graphemes.has(row.graphemeId) || !phonemes.has(row.phonemeId)) return Promise.resolve('missing');
      if (sounds.has(row.id) || soundPairTaken(row.graphemeId, row.phonemeId)) return Promise.resolve('taken');
      sounds.set(row.id, copy(row));
      return Promise.resolve(copy(row));
    },
    updateSound: (id, patch) => {
      const row = sounds.get(id);
      if (!row) return Promise.resolve('not-found');
      if (patch.phonemeId !== undefined) {
        if (!phonemes.has(patch.phonemeId)) return Promise.resolve('missing');
        if (soundPairTaken(row.graphemeId, patch.phonemeId, id)) return Promise.resolve('taken');
      }
      Object.assign(row, copy(patch));
      return Promise.resolve(copy(row));
    },
    deleteSound: (id) => {
      const row = sounds.get(id);
      if (!row) return Promise.resolve('not-found');
      if (soundUsed(id)) return Promise.resolve('in-use');
      sounds.delete(id);
      return Promise.resolve(copy(row));
    },

    listWords: (languageCode) => Promise.resolve(copy(languageRows(words, languageCode)).sort(byText)),
    findWord: (id) => Promise.resolve(copy(words.get(id))),
    findWordByText: (languageCode, text) =>
      Promise.resolve(copy(languageRows(words, languageCode).find((w) => w.text === text))),
    listSegments: (wordIds) => {
      const wanted = new Set(wordIds);
      return Promise.resolve(copy(segments.filter((segment) => wanted.has(segment.wordId))).sort(byPosition));
    },
    insertWord: (row, soundIds) =>
      lockLanguage(row.languageCode, async () => {
        if (!(await languageExists(row.languageCode))) return 'no-language';
        if (!allSoundsExist(soundIds)) return 'missing';
        if (words.has(row.id) || wordTextTaken(row.languageCode, row.text)) return 'taken';
        const stored = { ...copy(row), tags: normalizeTags(row.tags) };
        words.set(row.id, stored);
        setSegments(row.id, soundIds);
        return copy(stored);
      }),
    updateWord: (id, patch, soundIds) => {
      const row = words.get(id);
      if (!row) return Promise.resolve('not-found');
      if (soundIds && !allSoundsExist(soundIds)) return Promise.resolve('missing');
      if (patch.text !== undefined && wordTextTaken(row.languageCode, patch.text, id)) return Promise.resolve('taken');
      Object.assign(row, copy(patch));
      if (patch.tags !== undefined) row.tags = normalizeTags(patch.tags);
      if (soundIds) setSegments(id, soundIds);
      return Promise.resolve(copy(row));
    },
    deleteWord: (id) => {
      const row = words.get(id);
      if (!row) return Promise.resolve('not-found');
      words.delete(id);
      setSegments(id, []);
      return Promise.resolve(copy(row));
    },

    countByLanguage: (languageCode) =>
      Promise.resolve(
        languageRows(graphemes, languageCode).length +
          languageRows(phonemes, languageCode).length +
          languageRows(words, languageCode).length,
      ),
  };
}
