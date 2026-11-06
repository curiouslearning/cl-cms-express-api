import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ReferencedError, ValidationError } from '@/shared/http/errors';
import type { ReferenceTarget } from './phonics.projection';
import {
  normalizeTags,
  type GraphemePatch,
  type GraphemeRecord,
  type PhonemePatch,
  type PhonemeRecord,
  type PhonicsRepository,
  type SoundPatch,
  type SoundRecord,
  type WordPatch,
  type WordRecord,
} from './phonics.repository';
import type { Grapheme, Phoneme, PhonemeRef, SegmentSound, Sound, Usage, Word, WordSegment } from './phonics.types';
import type {
  CreateGraphemeInput,
  CreatePhonemeInput,
  CreateSoundInput,
  CreateWordInput,
  UpdateGraphemeInput,
  UpdatePhonemeInput,
  UpdateSoundInput,
  UpdateWordInput,
} from './phonics.validation';

/** References to phonics items from content versions (spec 017): the apps feature's ports, wired in app.ts. */
export interface ReferencePorts {
  /** Distinct contents whose live versions (of any schema version) reference any of the targets. */
  count: (targets: readonly ReferenceTarget[]) => Promise<number>;
  /** One usage per live content version referencing any of the targets. */
  usages: (targets: readonly ReferenceTarget[]) => Promise<Usage[]>;
}

export interface PhonicsServiceDeps {
  repository: PhonicsRepository;
  /** Supplied by the languages feature (wired in app.ts). */
  languageExists: (code: string) => Promise<boolean>;
  /** Supplied by the apps feature (wired in app.ts): deletes of referenced items are refused (409 REFERENCED). */
  references: ReferencePorts;
  now?: () => Date;
  generateId?: () => string;
}

export interface PhonicsService {
  listPhonemes: (languageCode: string) => Promise<Phoneme[]>;
  createPhoneme: (input: CreatePhonemeInput) => Promise<Phoneme>;
  updatePhoneme: (id: string, input: UpdatePhonemeInput) => Promise<Phoneme>;
  deletePhoneme: (id: string) => Promise<void>;

  // `base` = the public API origin (PUBLIC_API_BASE or the request's) for every `publicAudioUrl`.
  listGraphemes: (languageCode: string, base: string) => Promise<Grapheme[]>;
  getGrapheme: (id: string, base: string) => Promise<Grapheme>;
  createGrapheme: (input: CreateGraphemeInput, base: string) => Promise<Grapheme>;
  updateGrapheme: (id: string, input: UpdateGraphemeInput, base: string) => Promise<Grapheme>;
  /** Returns what was deleted, so stored files can be removed. */
  deleteGrapheme: (id: string) => Promise<{ grapheme: GraphemeRecord; sounds: SoundRecord[] }>;

  /** The sound of the grapheme in the path (404 when it belongs to another). */
  getSound: (graphemeId: string, soundId: string, base: string) => Promise<Sound>;
  addSound: (graphemeId: string, input: CreateSoundInput, base: string) => Promise<Sound>;
  updateSound: (graphemeId: string, soundId: string, input: UpdateSoundInput, base: string) => Promise<Sound>;
  deleteSound: (graphemeId: string, soundId: string) => Promise<SoundRecord>;

  listWords: (languageCode: string, base: string) => Promise<Word[]>;
  getWord: (id: string, base: string) => Promise<Word>;
  createWord: (input: CreateWordInput, base: string) => Promise<Word>;
  updateWord: (id: string, input: UpdateWordInput, base: string) => Promise<Word>;
  /** Returns what was deleted, so its audio can be removed. */
  deleteWord: (id: string) => Promise<WordRecord>;

  /** References to the grapheme and to its sounds (404 unknown grapheme). */
  graphemeUsages: (id: string) => Promise<Usage[]>;
  /** References to the sound and to its grapheme: what blocks deleting it (404 unknown, or another grapheme's). */
  soundUsages: (graphemeId: string, soundId: string) => Promise<Usage[]>;
  /** References to the word (404 unknown word). */
  wordUsages: (id: string) => Promise<Usage[]>;

  /** Graphemes + phonemes + words of a language (the language delete guard). */
  countForLanguage: (languageCode: string) => Promise<number>;
}

export const toPhoneme = (row: PhonemeRecord): Phoneme => ({
  id: row.id,
  languageCode: row.languageCode,
  label: row.label,
  ipa: row.ipa,
});

const toPhonemeRef = (row: PhonemeRecord): PhonemeRef => ({ id: row.id, label: row.label, ipa: row.ipa });

/** Where sound and word audio are served without credentials, to any origin (spec 011; mounted by app.ts). */
export const PUBLIC_GRAPHEME_AUDIO_PATH = '/api/public/graphemes';
export const PUBLIC_WORD_AUDIO_PATH = '/api/public/words';

export const soundAudioUrlOf = (base: string, graphemeId: string, soundId: string): string =>
  `${base}${PUBLIC_GRAPHEME_AUDIO_PATH}/${graphemeId}/sounds/${soundId}/audio`;
export const wordAudioUrlOf = (base: string, wordId: string): string => `${base}${PUBLIC_WORD_AUDIO_PATH}/${wordId}/audio`;

export const toSound = (row: SoundRecord, phoneme: PhonemeRecord, base: string): Sound => ({
  id: row.id,
  graphemeId: row.graphemeId,
  phoneme: toPhonemeRef(phoneme),
  hasAudio: row.audioKey !== null,
  publicAudioUrl: row.audioKey === null ? null : soundAudioUrlOf(base, row.graphemeId, row.id),
  sortOrder: row.sortOrder,
});

/** A 400 `VALIDATION_ERROR` naming the offending body field. */
export const invalid = (path: (string | number)[], message: string): ValidationError =>
  new ValidationError(message, [{ path, message }]);

const wordNotFound = (id: string): NotFoundError => new NotFoundError(`Word "${id}" not found`);
const graphemeNotFound = (id: string): NotFoundError => new NotFoundError(`Grapheme "${id}" not found`);
const soundNotFound = (id: string): NotFoundError => new NotFoundError(`Sound "${id}" not found`);

/** Looks phonemes up by id: the language's list first, then one by one (never expected, but never wrong). */
export type PhonemeLookup = (id: string) => Promise<PhonemeRecord>;

export function createPhonicsService({
  repository,
  languageExists,
  references,
  now = () => new Date(),
  generateId = randomUUID,
}: PhonicsServiceDeps): PhonicsService {
  /** The grapheme and its sounds. */
  const graphemeTargets = async (grapheme: GraphemeRecord): Promise<ReferenceTarget[]> => [
    { type: 'grapheme', id: grapheme.id },
    ...(await repository.listSounds([grapheme.id])).map((sound): ReferenceTarget => ({ type: 'sound', id: sound.id })),
  ];
  const soundTargets = (graphemeId: string, soundId: string): ReferenceTarget[] => [
    { type: 'sound', id: soundId },
    { type: 'grapheme', id: graphemeId },
  ];
  /** 409 REFERENCED when live content versions reference any target; checked before the repository delete. */
  const guard = async (what: string, targets: readonly ReferenceTarget[]): Promise<void> => {
    const contentCount = await references.count(targets);
    if (contentCount > 0) throw new ReferencedError(what, contentCount);
  };

  const requireLanguage = async (code: string): Promise<void> => {
    if (!(await languageExists(code))) throw invalid(['languageCode'], `Unknown language "${code}"`);
  };

  /** Phonemes of the languages, by id, with a fallback lookup for any other. */
  const phonemeLookup = async (languageCodes: Iterable<string>): Promise<PhonemeLookup> => {
    const known = new Map<string, PhonemeRecord>();
    for (const code of new Set(languageCodes)) {
      for (const row of await repository.listPhonemes(code)) known.set(row.id, row);
    }
    return async (id) => {
      const row = known.get(id) ?? (await repository.findPhoneme(id));
      if (!row) throw new Error(`Sound refers to phoneme ${id}, which does not exist`);
      return row;
    };
  };

  const presentGraphemes = async (rows: GraphemeRecord[], base: string): Promise<Grapheme[]> => {
    if (rows.length === 0) return [];
    const lookup = await phonemeLookup(rows.map((row) => row.languageCode));
    const sounds = await repository.listSounds(rows.map((row) => row.id));
    const byGrapheme = new Map<string, Sound[]>();
    for (const sound of sounds) {
      const list = byGrapheme.get(sound.graphemeId) ?? [];
      list.push(toSound(sound, await lookup(sound.phonemeId), base));
      byGrapheme.set(sound.graphemeId, list);
    }
    return rows.map((row) => ({
      id: row.id,
      languageCode: row.languageCode,
      text: row.text,
      notes: row.notes,
      hasImage: row.imageKey !== null,
      sounds: byGrapheme.get(row.id) ?? [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  };

  const presentGrapheme = async (row: GraphemeRecord, base: string): Promise<Grapheme> => {
    const [grapheme] = await presentGraphemes([row], base);
    if (!grapheme) throw new Error('A presented grapheme is missing');
    return grapheme;
  };

  const requireGrapheme = async (id: string): Promise<GraphemeRecord> => {
    const row = await repository.findGrapheme(id);
    if (!row) throw graphemeNotFound(id);
    return row;
  };

  /** The sound, when it belongs to the grapheme in the path; 404 otherwise. */
  const requireSound = async (graphemeId: string, soundId: string): Promise<SoundRecord> => {
    const sound = await repository.findSound(soundId);
    if (!sound || sound.graphemeId !== graphemeId) throw soundNotFound(soundId);
    return sound;
  };

  /** A phoneme of the grapheme's language, or a 400 on `phonemeId`. */
  const requirePhonemeFor = async (grapheme: GraphemeRecord, phonemeId: string): Promise<PhonemeRecord> => {
    const phoneme = await repository.findPhoneme(phonemeId);
    if (!phoneme || phoneme.languageCode !== grapheme.languageCode) {
      throw invalid(['phonemeId'], `Phoneme "${phonemeId}" is not a phoneme of "${grapheme.languageCode}"`);
    }
    return phoneme;
  };

  /** A language's sounds with their grapheme text and phoneme, by sound id: what segments may use. */
  const languageSounds = async (languageCode: string, base: string): Promise<Map<string, SegmentSound>> => {
    const graphemes = await repository.listGraphemes(languageCode);
    const texts = new Map(graphemes.map((g) => [g.id, g.text]));
    const lookup = await phonemeLookup([languageCode]);
    const sounds = new Map<string, SegmentSound>();
    for (const sound of await repository.listSounds(graphemes.map((g) => g.id))) {
      sounds.set(sound.id, { ...toSound(sound, await lookup(sound.phonemeId), base), graphemeText: texts.get(sound.graphemeId) ?? '' });
    }
    return sounds;
  };

  /** Every segment must be a sound of a grapheme of the language; the first that is not is a 400. */
  const checkSegments = async (languageCode: string, soundIds: readonly string[], base: string): Promise<void> => {
    const sounds = await languageSounds(languageCode, base);
    const index = soundIds.findIndex((id) => !sounds.has(id));
    if (index >= 0) throw invalid(['segments', index], `Segment ${String(index)} is not a sound of "${languageCode}"`);
  };

  const presentWords = async (rows: WordRecord[], base: string): Promise<Word[]> => {
    if (rows.length === 0) return [];
    const sounds = new Map<string, SegmentSound>();
    for (const code of new Set(rows.map((row) => row.languageCode))) {
      for (const [id, sound] of await languageSounds(code, base)) sounds.set(id, sound);
    }
    const segments = new Map<string, WordSegment[]>();
    for (const segment of await repository.listSegments(rows.map((row) => row.id))) {
      const sound = sounds.get(segment.soundId);
      if (!sound) throw new Error(`Word ${segment.wordId} refers to sound ${segment.soundId}, which is not in its language`);
      const list = segments.get(segment.wordId) ?? [];
      list.push({ position: segment.position, sound });
      segments.set(segment.wordId, list);
    }
    return rows.map((row) => ({
      id: row.id,
      languageCode: row.languageCode,
      text: row.text,
      gloss: row.gloss,
      tags: row.tags ?? [],
      hasAudio: row.audioKey !== null,
      publicAudioUrl: row.audioKey === null ? null : wordAudioUrlOf(base, row.id),
      segments: segments.get(row.id) ?? [],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  };

  const presentWord = async (row: WordRecord, base: string): Promise<Word> => {
    const [word] = await presentWords([row], base);
    if (!word) throw new Error('A presented word is missing');
    return word;
  };

  const requireWord = async (id: string): Promise<WordRecord> => {
    const row = await repository.findWord(id);
    if (!row) throw wordNotFound(id);
    return row;
  };

  const presentSound = async (row: SoundRecord, base: string): Promise<Sound> =>
    toSound(row, await (await phonemeLookup([]))(row.phonemeId), base);

  return {
    listPhonemes: async (languageCode) => (await repository.listPhonemes(languageCode)).map(toPhoneme),

    createPhoneme: async (input) => {
      await requireLanguage(input.languageCode);
      const at = now();
      const row = await repository.insertPhoneme({
        id: generateId(),
        languageCode: input.languageCode,
        label: input.label,
        ipa: input.ipa ?? null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`Phoneme "${input.label}" already exists in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid(['languageCode'], `Unknown language "${input.languageCode}"`);
      return toPhoneme(row);
    },

    updatePhoneme: async (id, input) => {
      const patch: PhonemePatch = {};
      if (input.label !== undefined) patch.label = input.label;
      if (input.ipa !== undefined) patch.ipa = input.ipa;
      const row = await repository.updatePhoneme(id, Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: now() });
      if (row === 'not-found') throw new NotFoundError(`Phoneme "${id}" not found`);
      if (row === 'taken') throw new ConflictError(`Phoneme "${input.label ?? ''}" already exists in this language`);
      return toPhoneme(row);
    },

    deletePhoneme: async (id) => {
      const outcome = await repository.deletePhoneme(id);
      if (outcome === 'not-found') throw new NotFoundError(`Phoneme "${id}" not found`);
      if (outcome === 'in-use') throw new ConflictError('This phoneme is used by a sound; remove the sound first');
    },

    listGraphemes: async (languageCode, base) => presentGraphemes(await repository.listGraphemes(languageCode), base),

    getGrapheme: async (id, base) => presentGrapheme(await requireGrapheme(id), base),

    createGrapheme: async (input, base) => {
      await requireLanguage(input.languageCode);
      const at = now();
      const row = await repository.insertGrapheme({
        id: generateId(),
        languageCode: input.languageCode,
        text: input.text,
        notes: input.notes,
        imageKey: null,
        imageType: null,
        imageFingerprint: null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`Grapheme "${input.text}" already exists in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid(['languageCode'], `Unknown language "${input.languageCode}"`);
      return presentGrapheme(row, base);
    },

    updateGrapheme: async (id, input, base) => {
      const patch: GraphemePatch = {};
      if (input.text !== undefined) patch.text = input.text;
      if (input.notes !== undefined) patch.notes = input.notes;
      const row = await repository.updateGrapheme(id, Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: now() });
      if (row === 'not-found') throw graphemeNotFound(id);
      if (row === 'taken') throw new ConflictError(`Grapheme "${input.text ?? ''}" already exists in this language`);
      return presentGrapheme(row, base);
    },

    deleteGrapheme: async (id) => {
      // Deleting a grapheme deletes its sounds: a reference to either blocks it (contract §8.5).
      await guard('This grapheme', await graphemeTargets(await requireGrapheme(id)));
      const outcome = await repository.deleteGrapheme(id);
      if (outcome === 'not-found') throw graphemeNotFound(id);
      if (outcome === 'in-use') throw new ConflictError('A sound of this grapheme is used in a word; change the word first');
      return outcome;
    },

    getSound: async (graphemeId, soundId, base) => presentSound(await requireSound(graphemeId, soundId), base),

    addSound: async (graphemeId, input, base) => {
      const grapheme = await requireGrapheme(graphemeId);
      const phoneme = await requirePhonemeFor(grapheme, input.phonemeId);
      const existing = await repository.listSounds([graphemeId]);
      const at = now();
      const row = await repository.insertSound({
        id: generateId(),
        graphemeId,
        phonemeId: phoneme.id,
        audioKey: null,
        audioType: null,
        audioFingerprint: null,
        sortOrder: existing.reduce((max, sound) => Math.max(max, sound.sortOrder + 1), 0),
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`The grapheme already has the phoneme "${phoneme.label}"`);
      // Gone between the checks and the write: the grapheme is a 404, the phoneme a 400.
      if (row === 'missing') {
        await requireGrapheme(graphemeId);
        throw invalid(['phonemeId'], `Phoneme "${input.phonemeId}" no longer exists`);
      }
      return toSound(row, phoneme, base);
    },

    updateSound: async (graphemeId, soundId, input, base) => {
      await requireSound(graphemeId, soundId);
      const patch: SoundPatch = {};
      if (input.phonemeId !== undefined) {
        patch.phonemeId = (await requirePhonemeFor(await requireGrapheme(graphemeId), input.phonemeId)).id;
      }
      if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
      const row = await repository.updateSound(soundId, Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: now() });
      if (row === 'not-found') throw soundNotFound(soundId);
      if (row === 'taken') throw new ConflictError('The grapheme already has this phoneme');
      if (row === 'missing') throw invalid(['phonemeId'], `Phoneme "${input.phonemeId ?? ''}" no longer exists`);
      return presentSound(row, base);
    },

    deleteSound: async (graphemeId, soundId) => {
      await requireSound(graphemeId, soundId);
      // A sound's projection carries its grapheme: a reference to either blocks it (contract §8.5).
      await guard('This sound', soundTargets(graphemeId, soundId));
      const outcome = await repository.deleteSound(soundId);
      if (outcome === 'not-found') throw soundNotFound(soundId);
      if (outcome === 'in-use') throw new ConflictError('This sound is used in a word; change the word first');
      return outcome;
    },

    listWords: async (languageCode, base) => presentWords(await repository.listWords(languageCode), base),

    getWord: async (id, base) => presentWord(await requireWord(id), base),

    createWord: async (input, base) => {
      await requireLanguage(input.languageCode);
      await checkSegments(input.languageCode, input.segments, base);
      const at = now();
      const row = await repository.insertWord(
        {
          id: generateId(),
          languageCode: input.languageCode,
          text: input.text,
          gloss: input.gloss ?? null,
          tags: normalizeTags(input.tags),
          audioKey: null,
          audioType: null,
          audioFingerprint: null,
          createdAt: at,
          updatedAt: at,
        },
        input.segments,
      );
      if (row === 'taken') throw new ConflictError(`Word "${input.text}" already exists in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid(['languageCode'], `Unknown language "${input.languageCode}"`);
      if (row === 'missing') throw invalid(['segments'], 'A segment sound no longer exists');
      return presentWord(row, base);
    },

    updateWord: async (id, input, base) => {
      const word = await requireWord(id);
      if (input.segments) await checkSegments(word.languageCode, input.segments, base);
      const patch: WordPatch = {};
      if (input.text !== undefined) patch.text = input.text;
      if (input.gloss !== undefined) patch.gloss = input.gloss;
      if (input.tags !== undefined) patch.tags = normalizeTags(input.tags);
      const changed =
        input.text !== undefined || input.segments !== undefined || input.gloss !== undefined || input.tags !== undefined;
      const row = await repository.updateWord(id, changed ? { ...patch, updatedAt: now() } : patch, input.segments);
      if (row === 'not-found') throw wordNotFound(id);
      if (row === 'taken') throw new ConflictError(`Word "${input.text ?? ''}" already exists in this language`);
      if (row === 'missing') throw invalid(['segments'], 'A segment sound no longer exists');
      return presentWord(row, base);
    },

    deleteWord: async (id) => {
      await guard('This word', [{ type: 'word', id: (await requireWord(id)).id }]);
      const outcome = await repository.deleteWord(id);
      if (outcome === 'not-found') throw wordNotFound(id);
      return outcome;
    },

    graphemeUsages: async (id) => references.usages(await graphemeTargets(await requireGrapheme(id))),
    soundUsages: async (graphemeId, soundId) => {
      await requireSound(graphemeId, soundId);
      return references.usages(soundTargets(graphemeId, soundId));
    },
    wordUsages: async (id) => references.usages([{ type: 'word', id: (await requireWord(id)).id }]),

    countForLanguage: (languageCode) => repository.countByLanguage(languageCode),
  };
}
