import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { fileFingerprint } from '@/shared/data/fingerprint';
import type { ObjectStore } from '@/shared/storage/object-store';
import { soundAudioKey, wordAudioKey } from './phonics.media';
import type { GraphemeRecord, PhonemeRecord, PhonicsRepository, SoundRecord, WordRecord } from './phonics.repository';

// Feed the Monster (FTM) seeder, `npm run db:seed:ftm` (spec 009, research R8). It only adds what is missing, so a
// second run changes nothing: rows are found by natural key (grapheme text, phoneme label, grapheme+phoneme, word
// text) and audio is attached only where none is stored yet. Source files are read, never moved.

const LANGUAGE = 'en';
const JSON_FILE = 'ftm_english.json';
const AUDIO_DIR = 'audios';
const AUDIO_TYPE = 'audio/mpeg';

/** Default `FTM_SOURCE_DIR`: the POC's bundled English content, next to this repository (read only). */
export const DEFAULT_FTM_SOURCE_DIR = '../Curious-Learning-Deploy/bundled-content/engines/ftm/lang/english';

const sourceDirSchema = z.object({
  FTM_SOURCE_DIR: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : DEFAULT_FTM_SOURCE_DIR)),
});

/** `FTM_SOURCE_DIR` (trimmed), or the default. */
export const ftmSourceDir = (env: NodeJS.ProcessEnv): string => sourceDirSchema.parse(env).FTM_SOURCE_DIR;

const stone = z.object({ StoneText: z.string() });
const ftmSchema = z.object({
  Levels: z.array(
    z.object({
      LevelMeta: z.object({ LevelType: z.string() }),
      Puzzles: z.array(
        z.object({
          targetstones: z.array(stone),
          foilstones: z.array(stone).default([]),
          prompt: z.object({ PromptText: z.string(), PromptAudio: z.string().optional() }),
        }),
      ),
    }),
  ),
});

type FtmContent = z.infer<typeof ftmSchema>;

/** A stable UUID (version 5 layout) for a name, so seeded rows get the same id in every database. */
export function nameUuid(name: string): string {
  const hash = createHash('sha1').update(`cl-cms:ftm:${name}`).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export interface FtmSeedDeps {
  repository: PhonicsRepository;
  objects: ObjectStore;
  /** Supplied by the languages feature. */
  languageExists: (code: string) => Promise<boolean>;
  sourceDir: string;
  now?: () => Date;
}

export interface FtmSeedReport {
  sourceDir: string;
  /** Distinct tiles (StoneText of every target and foil stone). */
  tiles: number;
  graphemesCreated: number;
  phonemesCreated: number;
  soundsCreated: number;
  soundAudioAttached: number;
  /** Distinct prompts of Word levels. */
  words: number;
  wordsCreated: number;
  wordAudioAttached: number;
  /** Audio files the content names that the folder does not have (relative to the source folder). */
  missingAudio: string[];
}

/** Tiles in first-seen order, and the distinct Word-level puzzles (first occurrence of each prompt wins). */
function readContent(content: FtmContent): { tiles: string[]; words: { text: string; tiles: string[]; audio: string }[] } {
  const tiles = new Set<string>();
  const words = new Map<string, { text: string; tiles: string[]; audio: string }>();
  for (const level of content.Levels) {
    for (const puzzle of level.Puzzles) {
      for (const { StoneText } of [...puzzle.targetstones, ...puzzle.foilstones]) {
        const tile = StoneText.trim();
        if (tile) tiles.add(tile);
      }
      const text = puzzle.prompt.PromptText.trim();
      if (level.LevelMeta.LevelType !== 'Word' || !text || words.has(text)) continue;
      const audioName = path.posix.basename((puzzle.prompt.PromptAudio ?? '').trim().replace(/\\/g, '/'));
      words.set(text, {
        text,
        tiles: puzzle.targetstones.map(({ StoneText }) => StoneText.trim()).filter((tile) => tile !== ''),
        audio: audioName || `${text}.mp3`,
      });
    }
  }
  return { tiles: [...tiles], words: [...words.values()] };
}

const isDirectory = (dir: string): boolean => existsSync(dir) && statSync(dir).isDirectory();

/** Loads the FTM English tiles, sounds, words and audio. Throws with a clear message when it cannot. */
export async function seedFtm({
  repository,
  objects,
  languageExists,
  sourceDir,
  now = () => new Date(),
}: FtmSeedDeps): Promise<FtmSeedReport> {
  const dir = path.resolve(sourceDir);
  if (!isDirectory(dir)) {
    throw new Error(`FTM source folder not found: ${dir}. Set FTM_SOURCE_DIR to the folder holding ${JSON_FILE} and ${AUDIO_DIR}/`);
  }
  const jsonFile = path.join(dir, JSON_FILE);
  if (!existsSync(jsonFile)) throw new Error(`${JSON_FILE} not found in ${dir} (FTM_SOURCE_DIR)`);
  if (!(await languageExists(LANGUAGE))) {
    throw new Error(`Language "${LANGUAGE}" does not exist: run npm run db:seed first`);
  }
  const { tiles, words } = readContent(ftmSchema.parse(JSON.parse(readFileSync(jsonFile, 'utf8'))));

  const report: FtmSeedReport = {
    sourceDir: dir,
    tiles: tiles.length,
    graphemesCreated: 0,
    phonemesCreated: 0,
    soundsCreated: 0,
    soundAudioAttached: 0,
    words: words.length,
    wordsCreated: 0,
    wordAudioAttached: 0,
    missingAudio: [],
  };

  /** The bytes of `audios/<name>`, or undefined (and noted as missing). */
  const audio = (name: string): Uint8Array | undefined => {
    const file = path.join(dir, AUDIO_DIR, name);
    if (existsSync(file)) return new Uint8Array(readFileSync(file));
    report.missingAudio.push(`${AUDIO_DIR}/${name}`);
    return undefined;
  };

  const grapheme = async (tile: string): Promise<GraphemeRecord> => {
    const found = await repository.findGraphemeByText(LANGUAGE, tile);
    if (found) return found;
    const at = now();
    const row = await repository.insertGrapheme({
      id: nameUuid(`grapheme:${LANGUAGE}:${tile}`),
      languageCode: LANGUAGE,
      text: tile,
      notes: '',
      imageKey: null,
      imageType: null,
      imageFingerprint: null,
      imageBytes: null,
      createdAt: at,
      updatedAt: at,
    });
    if (typeof row === 'string') throw new Error(`Grapheme "${tile}" could not be stored (${row}); run the seeder again`);
    report.graphemesCreated += 1;
    return row;
  };

  const phoneme = async (tile: string): Promise<PhonemeRecord> => {
    const found = await repository.findPhonemeByLabel(LANGUAGE, tile);
    if (found) return found;
    const at = now();
    const row = await repository.insertPhoneme({
      id: nameUuid(`phoneme:${LANGUAGE}:${tile}`),
      languageCode: LANGUAGE,
      label: tile,
      ipa: null,
      createdAt: at,
      updatedAt: at,
    });
    if (typeof row === 'string') throw new Error(`Phoneme "${tile}" could not be stored (${row}); run the seeder again`);
    report.phonemesCreated += 1;
    return row;
  };

  const sound = async (g: GraphemeRecord, p: PhonemeRecord): Promise<SoundRecord> => {
    const existing = await repository.listSounds([g.id]);
    const found = existing.find((s) => s.phonemeId === p.id);
    if (found) return found;
    const at = now();
    const row = await repository.insertSound({
      id: nameUuid(`sound:${g.id}:${p.id}`),
      graphemeId: g.id,
      phonemeId: p.id,
      audioKey: null,
      audioType: null,
      audioFingerprint: null,
      audioBytes: null,
      sortOrder: existing.reduce((max, s) => Math.max(max, s.sortOrder + 1), 0),
      createdAt: at,
      updatedAt: at,
    });
    if (typeof row === 'string') throw new Error(`The sound of "${g.text}" could not be stored (${row}); run the seeder again`);
    report.soundsCreated += 1;
    return row;
  };

  /** Tile → its sound id, for word segments. */
  const tileSounds = new Map<string, string>();
  for (const tile of tiles) {
    const g = await grapheme(tile);
    const s = await sound(g, await phoneme(tile));
    tileSounds.set(tile, s.id);
    if (s.audioKey !== null) continue;
    const bytes = audio(`${tile}.mp3`);
    if (!bytes) continue;
    const key = soundAudioKey(g.id, s.id, 'mp3');
    const stored = await objects.putBytes(key, bytes, AUDIO_TYPE);
    const audioFingerprint = fileFingerprint('audio', { key, contentType: AUDIO_TYPE, ...stored });
    await repository.updateSound(s.id, { audioKey: key, audioType: AUDIO_TYPE, audioFingerprint, audioBytes: stored.size, updatedAt: now() });
    report.soundAudioAttached += 1;
  }

  for (const entry of words) {
    let row: WordRecord | undefined = await repository.findWordByText(LANGUAGE, entry.text);
    if (!row) {
      const soundIds = entry.tiles.map((tile) => {
        const id = tileSounds.get(tile);
        if (!id) throw new Error(`Word "${entry.text}" uses the unknown tile "${tile}"`);
        return id;
      });
      const at = now();
      const inserted = await repository.insertWord(
        {
          id: nameUuid(`word:${LANGUAGE}:${entry.text}`),
          languageCode: LANGUAGE,
          text: entry.text,
          gloss: null,
          tags: null,
          audioKey: null,
          audioType: null,
          audioFingerprint: null,
          audioBytes: null,
          createdAt: at,
          updatedAt: at,
        },
        soundIds,
      );
      if (typeof inserted === 'string') throw new Error(`Word "${entry.text}" could not be stored (${inserted}); run the seeder again`);
      report.wordsCreated += 1;
      row = inserted;
    }
    if (row.audioKey !== null) continue;
    const bytes = audio(entry.audio);
    if (!bytes) continue;
    const key = wordAudioKey(row.id, 'mp3');
    const stored = await objects.putBytes(key, bytes, AUDIO_TYPE);
    const audioFingerprint = fileFingerprint('audio', { key, contentType: AUDIO_TYPE, ...stored });
    await repository.updateWord(row.id, { audioKey: key, audioType: AUDIO_TYPE, audioFingerprint, audioBytes: stored.size, updatedAt: now() });
    report.wordAudioAttached += 1;
  }
  return report;
}

/** The lines `npm run db:seed:ftm` prints. */
export function formatFtmReport(report: FtmSeedReport): string {
  const missing = report.missingAudio.length === 0 ? 'none' : report.missingAudio.join(', ');
  return [
    `FTM English from ${report.sourceDir}:`,
    `  tiles: ${String(report.tiles)} (created ${String(report.graphemesCreated)} graphemes, ${String(report.phonemesCreated)} phonemes, ${String(report.soundsCreated)} sounds; attached ${String(report.soundAudioAttached)} sound audio files)`,
    `  words: ${String(report.words)} (created ${String(report.wordsCreated)}; attached ${String(report.wordAudioAttached)} word audio files)`,
    `  missing audio (${String(report.missingAudio.length)}): ${missing}`,
  ].join('\n');
}
