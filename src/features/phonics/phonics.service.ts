import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError } from '@/shared/http/errors';
import type {
  GraphemePatch,
  GraphemeRecord,
  PhonemePatch,
  PhonemeRecord,
  PhonicsRepository,
  SoundPatch,
  SoundRecord,
} from './phonics.repository';
import type { Grapheme, Phoneme, PhonemeRef, Sound } from './phonics.types';
import type {
  CreateGraphemeInput,
  CreatePhonemeInput,
  CreateSoundInput,
  UpdateGraphemeInput,
  UpdatePhonemeInput,
  UpdateSoundInput,
} from './phonics.validation';

export interface PhonicsServiceDeps {
  repository: PhonicsRepository;
  /** Supplied by the languages feature (wired in app.ts). */
  languageExists: (code: string) => Promise<boolean>;
  now?: () => Date;
  generateId?: () => string;
}

export interface PhonicsService {
  listPhonemes: (languageCode: string) => Promise<Phoneme[]>;
  createPhoneme: (input: CreatePhonemeInput) => Promise<Phoneme>;
  updatePhoneme: (id: string, input: UpdatePhonemeInput) => Promise<Phoneme>;
  deletePhoneme: (id: string) => Promise<void>;

  listGraphemes: (languageCode: string) => Promise<Grapheme[]>;
  getGrapheme: (id: string) => Promise<Grapheme>;
  createGrapheme: (input: CreateGraphemeInput) => Promise<Grapheme>;
  updateGrapheme: (id: string, input: UpdateGraphemeInput) => Promise<Grapheme>;
  /** Returns what was deleted, so stored files can be removed. */
  deleteGrapheme: (id: string) => Promise<{ grapheme: GraphemeRecord; sounds: SoundRecord[] }>;

  addSound: (graphemeId: string, input: CreateSoundInput) => Promise<Sound>;
  updateSound: (graphemeId: string, soundId: string, input: UpdateSoundInput) => Promise<Sound>;
  deleteSound: (graphemeId: string, soundId: string) => Promise<SoundRecord>;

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

export const toSound = (row: SoundRecord, phoneme: PhonemeRecord): Sound => ({
  id: row.id,
  graphemeId: row.graphemeId,
  phoneme: toPhonemeRef(phoneme),
  hasAudio: row.audioKey !== null,
  sortOrder: row.sortOrder,
});

/** A 400 `VALIDATION_ERROR` naming the offending body field. */
export const invalid = (path: (string | number)[], message: string): ValidationError =>
  new ValidationError(message, [{ path, message }]);

const graphemeNotFound = (id: string): NotFoundError => new NotFoundError(`Grapheme "${id}" not found`);
const soundNotFound = (id: string): NotFoundError => new NotFoundError(`Sound "${id}" not found`);

/** Looks phonemes up by id: the language's list first, then one by one (never expected, but never wrong). */
export type PhonemeLookup = (id: string) => Promise<PhonemeRecord>;

export function createPhonicsService({
  repository,
  languageExists,
  now = () => new Date(),
  generateId = randomUUID,
}: PhonicsServiceDeps): PhonicsService {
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

  const presentGraphemes = async (rows: GraphemeRecord[]): Promise<Grapheme[]> => {
    if (rows.length === 0) return [];
    const lookup = await phonemeLookup(rows.map((row) => row.languageCode));
    const sounds = await repository.listSounds(rows.map((row) => row.id));
    const byGrapheme = new Map<string, Sound[]>();
    for (const sound of sounds) {
      const list = byGrapheme.get(sound.graphemeId) ?? [];
      list.push(toSound(sound, await lookup(sound.phonemeId)));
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

  const presentGrapheme = async (row: GraphemeRecord): Promise<Grapheme> => {
    const [grapheme] = await presentGraphemes([row]);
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

  const presentSound = async (row: SoundRecord): Promise<Sound> => toSound(row, await (await phonemeLookup([]))(row.phonemeId));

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

    listGraphemes: async (languageCode) => presentGraphemes(await repository.listGraphemes(languageCode)),

    getGrapheme: async (id) => presentGrapheme(await requireGrapheme(id)),

    createGrapheme: async (input) => {
      await requireLanguage(input.languageCode);
      const at = now();
      const row = await repository.insertGrapheme({
        id: generateId(),
        languageCode: input.languageCode,
        text: input.text,
        notes: input.notes,
        imageKey: null,
        imageType: null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new ConflictError(`Grapheme "${input.text}" already exists in "${input.languageCode}"`);
      return presentGrapheme(row);
    },

    updateGrapheme: async (id, input) => {
      const patch: GraphemePatch = {};
      if (input.text !== undefined) patch.text = input.text;
      if (input.notes !== undefined) patch.notes = input.notes;
      const row = await repository.updateGrapheme(id, Object.keys(patch).length === 0 ? patch : { ...patch, updatedAt: now() });
      if (row === 'not-found') throw graphemeNotFound(id);
      if (row === 'taken') throw new ConflictError(`Grapheme "${input.text ?? ''}" already exists in this language`);
      return presentGrapheme(row);
    },

    deleteGrapheme: async (id) => {
      const outcome = await repository.deleteGrapheme(id);
      if (outcome === 'not-found') throw graphemeNotFound(id);
      if (outcome === 'in-use') throw new ConflictError('A sound of this grapheme is used in a word; change the word first');
      return outcome;
    },

    addSound: async (graphemeId, input) => {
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
      return toSound(row, phoneme);
    },

    updateSound: async (graphemeId, soundId, input) => {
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
      return presentSound(row);
    },

    deleteSound: async (graphemeId, soundId) => {
      await requireSound(graphemeId, soundId);
      const outcome = await repository.deleteSound(soundId);
      if (outcome === 'not-found') throw soundNotFound(soundId);
      if (outcome === 'in-use') throw new ConflictError('This sound is used in a word; change the word first');
      return outcome;
    },

    countForLanguage: (languageCode) => repository.countByLanguage(languageCode),
  };
}
