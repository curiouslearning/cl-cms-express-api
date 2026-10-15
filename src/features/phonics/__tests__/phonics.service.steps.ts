import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { PhonicsRepository } from '../phonics.repository';
import type { UploadedFile } from '@/shared/http/multipart';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { createPhonicsMedia, graphemeImageKey, mediaType, soundAudioKey, wordAudioKey, type MediaKind } from '../phonics.media';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { createPhonicsService, type PhonicsService } from '../phonics.service';

const LANGUAGES = new Set(['en', 'fr']);
const BASE = 'http://api.test';

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: PhonicsRepository;
  let service: PhonicsService;
  let clock: Date;
  let ids: string[];
  let result: unknown;
  let thrown: unknown;

  const build = (): void => {
    service = createPhonicsService({
      repository,
      languageExists: (code) => Promise.resolve(LANGUAGES.has(code)),
      now: () => clock,
      generateId: () => {
        const id = ids.shift();
        if (!id) throw new Error('No more ids');
        return id;
      },
    });
  };

  beforeEach(() => {
    repository = createMockPhonicsRepository();
    clock = new Date();
    ids = [];
    result = undefined;
    thrown = undefined;
    build();
  });

  const phoneme = async (label: string, languageCode: string) => {
    const found = await repository.findPhonemeByLabel(languageCode, label);
    if (!found) throw new Error(`No phoneme ${label}`);
    return found;
  };

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  given(/^new ids are (.*)$/, (list: string) => {
    ids = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');
  });

  when(/^I create the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
    result = await service.createPhoneme({ languageCode, label });
  });

  when(/^I try to create the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
    thrown = await captureError(() => service.createPhoneme({ languageCode, label }));
  });

  when(/^I update the phoneme "([^"]*)" in "([^"]*)" with nothing$/, async (label: string, languageCode: string) => {
    result = await service.updatePhoneme((await phoneme(label, languageCode)).id, {});
  });

  then(/^the result should match (.*)$/, (json: string) => {
    expect(result).toMatchObject(JSON.parse(json) as object);
  });

  then(/^a "(.*)" should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });

  then(/^"([^"]*)" should have (\d+) phonemes$/, async (languageCode: string, n: string) => {
    expect(await repository.listPhonemes(languageCode)).toHaveLength(Number(n));
  });

  then(
    /^the stored phoneme "([^"]*)" in "([^"]*)" should have been created and updated at "(.*)"$/,
    async (label: string, languageCode: string, iso: string) => {
      const row = await phoneme(label, languageCode);
      expect([row.createdAt.toISOString(), row.updatedAt.toISOString()]).toEqual([iso, iso]);
    },
  );

  const kindOf = (kind: string): MediaKind => {
    if (kind === 'image' || kind === 'audio') return kind;
    throw new Error(`Unknown kind ${kind}`);
  };

  then(
    /^a "([^"]*)" (image|audio) upload should be stored as "([^"]*)" with the extension "([^"]*)"$/,
    (declared: string, kind: string, contentType: string, extension: string) => {
      expect(mediaType(kindOf(kind), declared)).toEqual({ contentType, extension });
    },
  );

  then(/^a "([^"]*)" (image|audio) upload should be refused$/, (declared: string, kind: string) => {
    expect(mediaType(kindOf(kind), declared)).toBeUndefined();
  });

  then(/^the image key of grapheme "([^"]*)" as "([^"]*)" should be "([^"]*)"$/, (id: string, ext: string, key: string) => {
    expect(graphemeImageKey(id, ext)).toBe(key);
  });

  then(
    /^the audio key of sound "([^"]*)" of grapheme "([^"]*)" as "([^"]*)" should be "([^"]*)"$/,
    (soundId: string, graphemeId: string, ext: string, key: string) => {
      expect(soundAudioKey(graphemeId, soundId, ext)).toBe(key);
    },
  );

  then(/^the audio key of word "([^"]*)" as "([^"]*)" should be "([^"]*)"$/, (id: string, ext: string, key: string) => {
    expect(wordAudioKey(id, ext)).toBe(key);
  });

  // Media and update times ----------------------------------------------------------------------------------------

  let scratch: string | undefined;
  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  /** A temporary upload of the given type (the in-memory store reads it). */
  const upload = (mimeType: string): UploadedFile => {
    scratch ??= mkdtempSync(path.join(tmpdir(), 'cl-media-'));
    const file = path.join(scratch, `upload-${String(Date.now())}-${mimeType.replace('/', '-')}`);
    writeFileSync(file, 'bytes');
    return { field: 'file', path: file, size: 5, originalName: 'f', mimeType, head: new Uint8Array(0) };
  };

  const media = () =>
    createPhonicsMedia({ repository, objects: createMemoryObjectStore(), service, now: () => clock });

  const graphemeId = async (text: string): Promise<string> => {
    const row = await repository.findGraphemeByText('en', text);
    if (!row) throw new Error(`No grapheme ${text}`);
    return row.id;
  };

  when(/^at "(.*)" an image is uploaded for the grapheme "(.*)"$/, async (iso: string, text: string) => {
    clock = new Date(iso);
    await media().putGraphemeImage(await graphemeId(text), upload('image/png'), BASE);
  });

  when(/^at "(.*)" the image of the grapheme "(.*)" is removed$/, async (iso: string, text: string) => {
    clock = new Date(iso);
    await media().deleteGraphemeImage(await graphemeId(text));
  });

  when(/^at "(.*)" the sounds of the grapheme "(.*)" are changed in every way$/, async (iso: string, text: string) => {
    clock = new Date(iso);
    ids = ['aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-0000000000a2'];
    const id = await graphemeId(text);
    const phoneme = await service.createPhoneme({ languageCode: 'en', label: '/s/' });
    const sound = await service.addSound(id, { phonemeId: phoneme.id }, BASE);
    await service.updateSound(id, sound.id, { sortOrder: 4 }, BASE);
    const files = media();
    await files.putSoundAudio(id, sound.id, upload('audio/mpeg'), BASE);
    await files.deleteSoundAudio(id, sound.id);
    await files.deleteSound(id, sound.id);
  });

  const firstSound = async (text: string): Promise<string> => {
    const [sound] = await repository.listSounds([await graphemeId(text)]);
    if (!sound) throw new Error(`Grapheme ${text} has no sound`);
    return sound.id;
  };

  when(/^I read the grapheme "(.*)" with the base "(.*)"$/, async (text: string, base: string) => {
    result = await service.getGrapheme(await graphemeId(text), base);
  });

  when(/^audio is uploaded for the first sound of the grapheme "(.*)" with the base "(.*)"$/, async (text: string, base: string) => {
    result = await media().putSoundAudio(await graphemeId(text), await firstSound(text), upload('audio/mpeg'), base);
  });

  when(/^I create the word "(.*)" from the first sounds of "(.*)" and "(.*)" with the base "(.*)"$/, async (text: string, a: string, b: string, base: string) => {
    ids = ['aaaaaaaa-0000-4000-8000-000000000001'];
    result = await service.createWord({ languageCode: 'en', text, segments: [await firstSound(a), await firstSound(b)] }, base);
  });

  when(/^audio is uploaded for the word "(.*)" with the base "(.*)"$/, async (text: string, base: string) => {
    const word = await repository.findWordByText('en', text);
    if (!word) throw new Error(`No word ${text}`);
    result = await media().putWordAudio(word.id, upload('audio/mpeg'), base);
  });

  then(/^the result field "(.*)" should equal (.+)$/, (path: string, json: string) => {
    const value = path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], result);
    expect(value).toEqual(JSON.parse(json));
  });

  then(/^the grapheme "(.*)" should have been updated at "(.*)"$/, async (text: string, iso: string) => {
    expect((await repository.findGrapheme(await graphemeId(text)))?.updatedAt.toISOString()).toBe(iso);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.service.feature'))], [steps]);
