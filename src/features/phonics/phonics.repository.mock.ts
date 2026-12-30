import { atomic, noRegistry, type AssetRegistryWriter, type MockUnit } from '@/shared/data/asset-registry';
import { asMockUnit, BatchError } from '@/shared/data/unit-of-work';
import type { BatchRegistryFacts } from './phonics.batch';
import { phonicsFixtures } from './phonics.fixtures';
import { graphemeFacts, phonemeFacts, wordFacts, type RegistryFacts } from './phonics.registry';
import {
  type ReferenceTargetKey,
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
  /** The asset registry writer (spec 019); every write is all-or-nothing with it. Default: none. */
  registry?: AssetRegistryWriter<MockUnit>;
  /** Counts the contents whose live versions reference any target (the apps feature's port). Default: none. */
  countReferences?: (targets: readonly ReferenceTargetKey[]) => Promise<number>;
}

const unguarded = new WeakMap<PhonicsRepository, (graphemeId: string) => ReturnType<PhonicsRepository['deleteGrapheme']>>();

/** Deletes a grapheme without the reference guard, on a mock repository (tests of the outdated-reference flags). */
export function mockDeleteGraphemeBehindGuard(repository: PhonicsRepository, graphemeId: string): ReturnType<PhonicsRepository['deleteGrapheme']> {
  const run = unguarded.get(repository);
  if (!run) throw new Error('Not a mock phonics repository');
  return run(graphemeId);
}

export function createMockPhonicsRepository(
  seed: PhonicsSeed = phonicsFixtures(),
  { languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run(), registry = noRegistry<MockUnit>(), countReferences = () => Promise.resolve(0) }: MockPhonicsOptions = {},
): PhonicsRepository {
  /** Off only while a test deletes "behind the guard" (what a delete racing a content save would have left). */
  let guardOn = true;
  const count = (targets: readonly ReferenceTargetKey[]): Promise<number> => (guardOn ? countReferences(targets) : Promise.resolve(0));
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

  /** Runs a write all-or-nothing: if it (or its registry write) throws, the collections go back as they were. */
  /** Puts the undo of every collection on `unit`: what runs when the unit that owns it fails. */
  const remember = (unit: MockUnit): void => {
    {
      const saved = {
        graphemes: structuredClone([...graphemes]),
        phonemes: structuredClone([...phonemes]),
        sounds: structuredClone([...sounds]),
        words: structuredClone([...words]),
        segments: structuredClone(segments),
      };
      unit.undo.push(() => {
        for (const [map, entries] of [
          [graphemes, saved.graphemes],
          [phonemes, saved.phonemes],
          [sounds, saved.sounds],
          [words, saved.words],
        ] as const) {
          map.clear();
          for (const [id, row] of entries as [string, never][]) map.set(id, row);
        }
        segments = saved.segments;
      });
    }
  };

  const write = <T>(run: (unit: MockUnit) => Promise<T>): Promise<T> =>
    atomic((unit) => {
      remember(unit);
      return run(unit);
    });

  const sync = async (
    unit: MockUnit,
    kind: 'grapheme' | 'phoneme' | 'word',
    id: string,
    at: Date,
    mode: 'register' | 'touch',
  ): Promise<void> => {
    let facts: RegistryFacts;
    let languageCode: string;
    if (kind === 'grapheme') {
      const row = graphemes.get(id);
      if (!row) return;
      languageCode = row.languageCode;
      facts = graphemeFacts(row, [...sounds.values()].filter((s) => s.graphemeId === id));
    } else if (kind === 'phoneme') {
      const row = phonemes.get(id);
      if (!row) return;
      languageCode = row.languageCode;
      facts = phonemeFacts(row);
    } else {
      const row = words.get(id);
      if (!row) return;
      languageCode = row.languageCode;
      facts = wordFacts(row, segments.filter((s) => s.wordId === id).sort(byPosition).map((s) => s.soundId));
    }
    if (mode === 'register') await registry.register(unit, { id, languageCode, type: kind, ...facts, at });
    else await registry.touch(unit, id, { ...facts, at });
  };

  // The base seed's assets are registered when the repository is built (the registry writes are immediate).
  const seedUnit: MockUnit = { undo: [] };
  for (const row of graphemes.values()) void sync(seedUnit, 'grapheme', row.id, row.createdAt, 'register');
  for (const row of phonemes.values()) void sync(seedUnit, 'phoneme', row.id, row.createdAt, 'register');
  for (const row of words.values()) void sync(seedUnit, 'word', row.id, row.createdAt, 'register');

  /** Serialises with content saves of the language (they hold the same lock), as row locks do on Postgres. */
  const underLanguageLock = <T>(code: string | undefined, run: () => Promise<T>): Promise<T> =>
    code === undefined ? run() : lockLanguage(code, run);

  const languageRows = <T extends { languageCode: string }>(rows: Map<string, T>, languageCode: string): T[] =>
    [...rows.values()].filter((row) => row.languageCode === languageCode);

  const repository: PhonicsRepository = {
    listGraphemes: (languageCode) => Promise.resolve(copy(languageRows(graphemes, languageCode)).sort(byText)),
    findGrapheme: (id) => Promise.resolve(copy(graphemes.get(id))),
    findGraphemeByText: (languageCode, text) =>
      Promise.resolve(copy(languageRows(graphemes, languageCode).find((g) => g.text === text))),
    insertGrapheme: (row) =>
      lockLanguage(row.languageCode, () =>
        write(async (unit) => {
          if (!(await languageExists(row.languageCode))) return 'no-language';
          if (graphemes.has(row.id) || graphemeTextTaken(row.languageCode, row.text)) return 'taken';
          graphemes.set(row.id, copy(row));
          await sync(unit, 'grapheme', row.id, row.createdAt, 'register');
          return copy(row);
        }),
      ),
    updateGrapheme: (id, patch) =>
      write(async (unit) => {
        const row = graphemes.get(id);
        if (!row) return 'not-found';
        if (patch.text !== undefined && graphemeTextTaken(row.languageCode, patch.text, id)) return 'taken';
        Object.assign(row, copy(patch));
        if (Object.keys(patch).length > 0) await sync(unit, 'grapheme', id, patch.updatedAt ?? new Date(), 'touch');
        return copy(row);
      }),
    deleteGrapheme: (id) =>
      underLanguageLock(graphemes.get(id)?.languageCode, () => write(async (unit) => {
        const grapheme = graphemes.get(id);
        if (!grapheme) return 'not-found';
        const own = [...sounds.values()].filter((s) => s.graphemeId === id);
        const referenced = await count([{ type: 'grapheme', id }, ...own.map((s): ReferenceTargetKey => ({ type: 'sound', id: s.id }))]);
        if (referenced > 0) return { referenced };
        if (own.some((s) => soundUsed(s.id))) return 'in-use';
        for (const sound of own) sounds.delete(sound.id);
        graphemes.delete(id);
        await registry.retire(unit, id, new Date());
        return { grapheme: copy(grapheme), sounds: copy(own).sort(bySortOrder) };
      })),

    listPhonemes: (languageCode) => Promise.resolve(copy(languageRows(phonemes, languageCode)).sort(byLabel)),
    findPhoneme: (id) => Promise.resolve(copy(phonemes.get(id))),
    findPhonemeByLabel: (languageCode, label) =>
      Promise.resolve(copy(languageRows(phonemes, languageCode).find((p) => p.label === label))),
    insertPhoneme: (row) =>
      lockLanguage(row.languageCode, () =>
        write(async (unit) => {
          if (!(await languageExists(row.languageCode))) return 'no-language';
          if (phonemes.has(row.id) || phonemeLabelTaken(row.languageCode, row.label)) return 'taken';
          phonemes.set(row.id, copy(row));
          await sync(unit, 'phoneme', row.id, row.createdAt, 'register');
          return copy(row);
        }),
      ),
    updatePhoneme: (id, patch) =>
      write(async (unit) => {
        const row = phonemes.get(id);
        if (!row) return 'not-found';
        if (patch.label !== undefined && phonemeLabelTaken(row.languageCode, patch.label, id)) return 'taken';
        Object.assign(row, copy(patch));
        if (Object.keys(patch).length > 0) await sync(unit, 'phoneme', id, patch.updatedAt ?? new Date(), 'touch');
        return copy(row);
      }),
    deletePhoneme: (id) =>
      write(async (unit) => {
        const row = phonemes.get(id);
        if (!row) return 'not-found';
        if ([...sounds.values()].some((s) => s.phonemeId === id)) return 'in-use';
        phonemes.delete(id);
        await registry.retire(unit, id, new Date());
        return copy(row);
      }),

    listSounds: (graphemeIds) => {
      const wanted = new Set(graphemeIds);
      return Promise.resolve(copy([...sounds.values()].filter((s) => wanted.has(s.graphemeId))).sort(bySortOrder));
    },
    findSound: (id) => Promise.resolve(copy(sounds.get(id))),
    findExisting: (targets) => {
      const exists = ({ type, id }: ReferenceTargetKey): boolean =>
        type === 'grapheme' ? graphemes.has(id) : type === 'word' ? words.has(id) : graphemes.has(sounds.get(id)?.graphemeId ?? '');
      return Promise.resolve(new Set(targets.filter(exists).map(({ type, id }) => `${type}:${id}`)));
    },
    insertSound: (row: SoundRecord) =>
      write(async (unit) => {
        if (!graphemes.has(row.graphemeId) || !phonemes.has(row.phonemeId)) return 'missing';
        if (sounds.has(row.id) || soundPairTaken(row.graphemeId, row.phonemeId)) return 'taken';
        sounds.set(row.id, copy(row));
        await sync(unit, 'grapheme', row.graphemeId, row.createdAt, 'touch');
        return copy(row);
      }),
    updateSound: (id, patch) =>
      write(async (unit) => {
        const row = sounds.get(id);
        if (!row) return 'not-found';
        if (patch.phonemeId !== undefined) {
          if (!phonemes.has(patch.phonemeId)) return 'missing';
          if (soundPairTaken(row.graphemeId, patch.phonemeId, id)) return 'taken';
        }
        Object.assign(row, copy(patch));
        if (Object.keys(patch).length > 0) await sync(unit, 'grapheme', row.graphemeId, patch.updatedAt ?? new Date(), 'touch');
        return copy(row);
      }),
    deleteSound: (id) =>
      underLanguageLock(graphemes.get(sounds.get(id)?.graphemeId ?? '')?.languageCode, () => write(async (unit) => {
        const row = sounds.get(id);
        if (!row) return 'not-found';
        const referenced = await count([{ type: 'sound', id }, { type: 'grapheme', id: row.graphemeId }]);
        if (referenced > 0) return { referenced };
        if (soundUsed(id)) return 'in-use';
        sounds.delete(id);
        await sync(unit, 'grapheme', row.graphemeId, new Date(), 'touch');
        return copy(row);
      })),

    listWords: (languageCode) => Promise.resolve(copy(languageRows(words, languageCode)).sort(byText)),
    findWord: (id) => Promise.resolve(copy(words.get(id))),
    findWordByText: (languageCode, text) =>
      Promise.resolve(copy(languageRows(words, languageCode).find((w) => w.text === text))),
    listSegments: (wordIds) => {
      const wanted = new Set(wordIds);
      return Promise.resolve(copy(segments.filter((segment) => wanted.has(segment.wordId))).sort(byPosition));
    },
    insertWord: (row, soundIds) =>
      lockLanguage(row.languageCode, () =>
        write(async (unit) => {
          if (!(await languageExists(row.languageCode))) return 'no-language';
          if (!allSoundsExist(soundIds)) return 'missing';
          if (words.has(row.id) || wordTextTaken(row.languageCode, row.text)) return 'taken';
          const stored = { ...copy(row), tags: normalizeTags(row.tags) };
          words.set(row.id, stored);
          setSegments(row.id, soundIds);
          await sync(unit, 'word', row.id, row.createdAt, 'register');
          return copy(stored);
        }),
      ),
    updateWord: (id, patch, soundIds) =>
      write(async (unit) => {
        const row = words.get(id);
        if (!row) return 'not-found';
        if (soundIds && !allSoundsExist(soundIds)) return 'missing';
        if (patch.text !== undefined && wordTextTaken(row.languageCode, patch.text, id)) return 'taken';
        Object.assign(row, copy(patch));
        if (patch.tags !== undefined) row.tags = normalizeTags(patch.tags);
        if (soundIds) setSegments(id, soundIds);
        if (Object.keys(patch).length > 0 || soundIds) await sync(unit, 'word', id, patch.updatedAt ?? new Date(), 'touch');
        return copy(row);
      }),
    deleteWord: (id) =>
      underLanguageLock(words.get(id)?.languageCode, () => write(async (unit) => {
        const row = words.get(id);
        if (!row) return 'not-found';
        const referenced = await count([{ type: 'word', id }]);
        if (referenced > 0) return { referenced };
        words.delete(id);
        setSegments(id, []);
        await registry.retire(unit, id, new Date());
        return copy(row);
      })),

    countByLanguage: (languageCode) =>
      Promise.resolve(
        languageRows(graphemes, languageCode).length +
          languageRows(phonemes, languageCode).length +
          languageRows(words, languageCode).length,
      ),

    // ---- batch writes: own collections only, undone with the caller's unit ----
    insertPhonemes: async (rows, handle) => {
      remember(asMockUnit(handle));
      for (const [index, row] of rows.entries()) {
        if (!(await languageExists(row.languageCode))) throw new BatchError(index, 'no-language');
        if (phonemes.has(row.id) || phonemeLabelTaken(row.languageCode, row.label)) throw new BatchError(index, 'taken');
        phonemes.set(row.id, copy(row));
      }
    },
    updatePhonemes: (updates, handle) => {
      remember(asMockUnit(handle));
      for (const [index, { id, patch }] of updates.entries()) {
        const row = phonemes.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        if (patch.label !== undefined && phonemeLabelTaken(row.languageCode, patch.label, id)) throw new BatchError(index, 'taken');
        Object.assign(row, copy(patch));
      }
      return Promise.resolve();
    },
    insertGraphemes: async (rows, handle) => {
      remember(asMockUnit(handle));
      for (const [index, row] of rows.entries()) {
        if (!(await languageExists(row.languageCode))) throw new BatchError(index, 'no-language');
        if (graphemes.has(row.id) || graphemeTextTaken(row.languageCode, row.text)) throw new BatchError(index, 'taken');
        graphemes.set(row.id, copy(row));
      }
    },
    updateGraphemes: (updates, handle) => {
      remember(asMockUnit(handle));
      for (const [index, { id, patch }] of updates.entries()) {
        const row = graphemes.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        if (patch.text !== undefined && graphemeTextTaken(row.languageCode, patch.text, id)) throw new BatchError(index, 'taken');
        Object.assign(row, copy(patch));
      }
      return Promise.resolve();
    },
    insertGraphemeSounds: (rows, handle) => {
      remember(asMockUnit(handle));
      for (const [index, row] of rows.entries()) {
        if (!graphemes.has(row.graphemeId) || !phonemes.has(row.phonemeId)) throw new BatchError(index, 'missing');
        if (sounds.has(row.id) || soundPairTaken(row.graphemeId, row.phonemeId)) throw new BatchError(index, 'taken');
        sounds.set(row.id, copy(row));
      }
      return Promise.resolve();
    },
    updateGraphemeSounds: (updates, handle) => {
      remember(asMockUnit(handle));
      for (const [index, { id, patch }] of updates.entries()) {
        const row = sounds.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        Object.assign(row, copy(patch));
      }
      return Promise.resolve();
    },
    lockAssets: () => Promise.resolve(),
    nextSoundOrders: (graphemeIds) => {
      const wanted = new Set(graphemeIds);
      const next = new Map<string, number>();
      for (const sound of sounds.values()) if (wanted.has(sound.graphemeId)) next.set(sound.graphemeId, Math.max(next.get(sound.graphemeId) ?? 0, sound.sortOrder + 1));
      return Promise.resolve(next);
    },
    insertWords: async (rows, handle) => {
      remember(asMockUnit(handle));
      for (const [index, row] of rows.entries()) {
        if (!(await languageExists(row.languageCode))) throw new BatchError(index, 'no-language');
        if (words.has(row.id) || wordTextTaken(row.languageCode, row.text)) throw new BatchError(index, 'taken');
        words.set(row.id, { ...copy(row), tags: normalizeTags(row.tags) });
      }
    },
    updateWords: (updates, handle) => {
      remember(asMockUnit(handle));
      for (const [index, { id, patch }] of updates.entries()) {
        const row = words.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        if (patch.text !== undefined && wordTextTaken(row.languageCode, patch.text, id)) throw new BatchError(index, 'taken');
        Object.assign(row, copy(patch));
        if (patch.tags !== undefined) row.tags = normalizeTags(patch.tags);
      }
      return Promise.resolve();
    },
    insertWordSegments: (items, handle) => {
      remember(asMockUnit(handle));
      for (const [index, { wordId, soundIds }] of items.entries()) {
        if (!words.has(wordId)) throw new BatchError(index, 'not-found');
        if (!allSoundsExist(soundIds)) throw new BatchError(index, 'missing');
        setSegments(wordId, soundIds);
      }
      return Promise.resolve();
    },
    registryFacts: (ids) =>
      Promise.resolve(
        ids.flatMap((id): BatchRegistryFacts[] => {
          const grapheme = graphemes.get(id);
          if (grapheme) return [{ id, type: 'grapheme', languageCode: grapheme.languageCode, ...graphemeFacts(grapheme, [...sounds.values()].filter((s) => s.graphemeId === id)) }];
          const phoneme = phonemes.get(id);
          if (phoneme) return [{ id, type: 'phoneme', languageCode: phoneme.languageCode, ...phonemeFacts(phoneme) }];
          const word = words.get(id);
          if (word) return [{ id, type: 'word', languageCode: word.languageCode, ...wordFacts(word, segments.filter((s) => s.wordId === id).sort(byPosition).map((s) => s.soundId)) }];
          return [];
        }),
      ),
  };
  unguarded.set(repository, async (graphemeId) => {
    guardOn = false;
    try {
      return await repository.deleteGrapheme(graphemeId);
    } finally {
      guardOn = true;
    }
  });
  return repository;
}