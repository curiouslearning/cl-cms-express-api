import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { baseGraphemeId } from '../phonics.fixtures';
import type { PhonicsRepository, SoundRecord } from '../phonics.repository';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { ftmSourceDir, seedFtm, type FtmSeedReport } from '../phonics.seed-ftm';

const FIXTURE = path.join(__dirname, 'fixtures', 'ftm');
const AUDIOS = path.join(FIXTURE, 'audios');

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: PhonicsRepository;
  let objects: ObjectStore;
  /** Every key written, so the state of the store can be compared. */
  let written: Map<string, string>;
  let sourceDir: string;
  let english: boolean;
  let report: FtmSeedReport | undefined;
  let failure: string | undefined;
  let remembered: string;
  let scratch: string | undefined;

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString();

  given('the base seed in a phonics repository and an empty object store', () => {
    repository = createMockPhonicsRepository();
    const memory = createMemoryObjectStore();
    written = new Map();
    objects = {
      ...memory,
      putBytes: async (key, bytes, type) => {
        written.set(key, `${type}:${text(bytes)}`);
        return memory.putBytes(key, bytes, type);
      },
      putFile: () => Promise.reject(new Error('The seeder must never move source files (putFile)')),
    };
    english = true;
    report = undefined;
    failure = undefined;
  });

  given('the FTM fixture folder', () => {
    sourceDir = FIXTURE;
  });

  given(/^the FTM source folder is "(.*)"$/, (dir: string) => {
    sourceDir = dir;
  });

  given('the FTM source folder has no ftm_english.json', () => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-ftm-'));
    sourceDir = scratch;
  });

  given('English does not exist', () => {
    english = false;
  });

  const run = () =>
    seedFtm({
      repository,
      objects,
      languageExists: (code) => Promise.resolve(english && code === 'en'),
      sourceDir,
      now: () => new Date('2026-10-20T00:00:00.000Z'),
    });

  when('the FTM seeder runs', async () => {
    report = await run();
  });

  when('the FTM seeder runs and fails', async () => {
    try {
      await run();
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
    expect(failure).toBeDefined();
  });

  const grapheme = async (tile: string) => {
    const found = await repository.findGraphemeByText('en', tile);
    if (!found) throw new Error(`No grapheme ${tile}`);
    return found;
  };
  const soundOf = async (tile: string): Promise<SoundRecord> => {
    const g = await grapheme(tile);
    const [sound] = await repository.listSounds([g.id]);
    if (!sound) throw new Error(`No sound for ${tile}`);
    return sound;
  };
  const word = async (value: string) => {
    const found = await repository.findWordByText('en', value);
    if (!found) throw new Error(`No word ${value}`);
    return found;
  };
  const stored = async (key: string | null): Promise<string | undefined> => {
    if (key === null) return undefined;
    const object = await objects.get(key);
    return object && `${object.contentType}:${text(object.bytes)}`;
  };
  /** A file of its own, as an upload's (Git Issue #39): a second write never takes the place of the first. */
  const expectOwnFile = (key: string | null, dir: string): void => {
    expect(key?.startsWith(`${dir}/audio/`)).toBe(true);
    expect(key?.slice(dir.length)).toMatch(/^\/audio\/[0-9a-f-]{36}\.mp3$/);
  };
  const mp3 = (file: string): string => `audio/mpeg:${readFileSync(path.join(AUDIOS, file), 'utf8')}`;

  then(
    /^the report should say (\d+) tiles: (\d+) grapheme, (\d+) phoneme and (\d+) sound created$/,
    (tiles: string, g: string, p: string, s: string) => {
      expect(report).toMatchObject({
        tiles: Number(tiles),
        graphemesCreated: Number(g),
        phonemesCreated: Number(p),
        soundsCreated: Number(s),
      });
    },
  );

  then(/^the "(.*)" grapheme count should be (\d+)$/, async (languageCode: string, n: string) => {
    expect(await repository.listGraphemes(languageCode)).toHaveLength(Number(n));
  });

  then(/^the grapheme "(.*)" in "(.*)" should have exactly one sound, of the phoneme "(.*)"$/, async (tile: string, _l: string, label: string) => {
    const sounds = await repository.listSounds([(await grapheme(tile)).id]);
    expect(sounds).toHaveLength(1);
    expect((await repository.findPhoneme(sounds[0]?.phonemeId ?? ''))?.label).toBe(label);
  });

  then(/^the grapheme "(.*)" in "(.*)" should still have the base id and one sound$/, async (tile: string) => {
    const g = await grapheme(tile);
    expect(g.id).toBe(baseGraphemeId(tile));
    expect(await repository.listSounds([g.id])).toHaveLength(1);
  });

  then(/^the sounds of (.*) should have the audio of their mp3$/, async (list: string) => {
    for (const [, tile = ''] of list.matchAll(/"([^"]+)"/g)) {
      const sound = await soundOf(tile);
      expectOwnFile(sound.audioKey, `graphemes/${sound.graphemeId}/sounds/${sound.id}`);
      expect(await stored(sound.audioKey)).toBe(mp3(`${tile}.mp3`));
      // CLT-130: the size of the stored file is kept with its key.
      expect(sound.audioBytes).toBe(statSync(path.join(AUDIOS, `${tile}.mp3`)).size);
    }
  });

  then(/^the sound of "(.*)" should have no audio$/, async (tile: string) => {
    expect((await soundOf(tile)).audioKey).toBeNull();
  });

  then(
    /^the report should say (\d+) sound audio files attached and list the missing "(.*)"$/,
    (n: string, missing: string) => {
      expect(report?.soundAudioAttached).toBe(Number(n));
      expect(report?.missingAudio).toContain(missing);
    },
  );

  then(/^the "(.*)" words should be "(.*)"$/, async (languageCode: string, texts: string) => {
    expect((await repository.listWords(languageCode)).map((w) => w.text).join(', ')).toBe(texts);
  });

  then(/^the word "(.*)" should have the segments of "(.*)"$/, async (value: string, tiles: string) => {
    const segments = await repository.listSegments([(await word(value)).id]);
    const expected = await Promise.all(tiles.split(', ').map(async (tile) => (await soundOf(tile)).id));
    expect(segments.map((segment) => segment.soundId)).toEqual(expected);
  });

  then(/^the word "(.*)" should have the audio of "(.*)"$/, async (value: string, file: string) => {
    const row = await word(value);
    expectOwnFile(row.audioKey, `words/${row.id}`);
    expect(await stored(row.audioKey)).toBe(mp3(file));
    expect(row.audioBytes).toBe(statSync(path.join(AUDIOS, file)).size);
  });

  then(/^the word "(.*)" should have no audio$/, async (value: string) => {
    expect((await word(value)).audioKey).toBeNull();
  });

  then(
    /^the report should say (\d+) words created, (\d+) word audio attached, and list the missing "(.*)"$/,
    (n: string, audio: string, missing: string) => {
      expect(report).toMatchObject({ words: 2, wordsCreated: Number(n), wordAudioAttached: Number(audio) });
      expect(report?.missingAudio).toEqual(['audios/q.mp3', missing]);
    },
  );

  const snapshot = async (): Promise<string> => {
    const graphemes = await repository.listGraphemes('en');
    return JSON.stringify({
      graphemes,
      phonemes: await repository.listPhonemes('en'),
      sounds: await repository.listSounds(graphemes.map((g) => g.id)),
      words: await repository.listWords('en'),
      segments: await repository.listSegments((await repository.listWords('en')).map((w) => w.id)),
      objects: [...written.entries()],
    });
  };

  when('I remember the phonics data and the stored objects', async () => {
    remembered = await snapshot();
    written.clear();
  });

  then('the phonics data and the stored objects should be as remembered', async () => {
    expect(written.size).toBe(0);
    const now = JSON.parse(await snapshot()) as { objects: unknown };
    const before = JSON.parse(remembered) as { objects: unknown };
    expect({ ...now, objects: null }).toEqual({ ...before, objects: null });
  });

  then('the report should say nothing was created or attached', () => {
    expect(report).toMatchObject({
      graphemesCreated: 0,
      phonemesCreated: 0,
      soundsCreated: 0,
      soundAudioAttached: 0,
      wordsCreated: 0,
      wordAudioAttached: 0,
    });
  });

  given(/^the sound of "(.*)" already has its own audio$/, async (tile: string) => {
    const sound = await soundOf(tile);
    const key = `graphemes/${sound.graphemeId}/sounds/${sound.id}/audio.ogg`;
    await objects.putBytes(key, new TextEncoder().encode('my own'), 'audio/ogg');
    await repository.updateSound(sound.id, { audioKey: key, audioType: 'audio/ogg' });
  });

  then(/^the sound of "(.*)" should still have its own audio$/, async (tile: string) => {
    expect(await stored((await soundOf(tile)).audioKey)).toBe('audio/ogg:my own');
  });

  given(/^the word "(.*)" already exists without segments$/, async (value: string) => {
    const at = new Date('2026-10-14T00:00:00.000Z');
    await repository.insertWord(
      { id: '77777777-0000-4000-8000-000000000001', languageCode: 'en', text: value, gloss: null, tags: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at },
      [],
    );
  });

  then(/^the word "(.*)" should still have no segments$/, async (value: string) => {
    expect(await repository.listSegments([(await word(value)).id])).toEqual([]);
  });

  then(/^the failure should mention "(.*)"$/, (fragment: string) => {
    expect(failure).toContain(fragment);
  });

  then(/^the FTM source folder for an empty environment should be "(.*)"$/, (dir: string) => {
    expect(ftmSourceDir({})).toBe(dir);
  });

  then(/^the FTM source folder for FTM_SOURCE_DIR "(.*)" should be "(.*)"$/, (value: string, dir: string) => {
    expect(ftmSourceDir({ FTM_SOURCE_DIR: value })).toBe(dir);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.seed-ftm.service.feature'))], [steps]);
