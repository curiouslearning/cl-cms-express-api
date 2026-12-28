import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { PhonicsRepository } from '../phonics.repository';
import type { UploadedFile } from '@/shared/http/multipart';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { createPhonicsDraftTargets, createPhonicsMedia, graphemeImageKey, mediaType, soundAudioKey, wordAudioKey, type MediaKind } from '../phonics.media';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { projectReferences, type Projected, type ReferenceTarget } from '../phonics.projection';
import { createPhonicsService, type PhonicsService } from '../phonics.service';

const LANGUAGES = new Set(['en', 'fr']);
const BASE = 'http://api.test';

const EDITOR = { email: 'ed@example.org', credential: 'session' } as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: PhonicsRepository;
  let service: PhonicsService;
  let clock: Date;
  let ids: string[];
  let result: unknown;
  let thrown: unknown;
  /** Targets the stand-in apps port says are referenced (counted inside the repository's delete). */
  let referencedIds: Set<string>;
  const referenced = (targets: readonly ReferenceTarget[]): number => (targets.some((t) => referencedIds.has(t.id)) ? 2 : 0);

  const build = (): void => {
    service = createPhonicsService({
      repository,
      languageExists: (code) => Promise.resolve(LANGUAGES.has(code)),
      references: { usages: () => Promise.resolve([]) },
      now: () => clock,
      generateId: () => {
        const id = ids.shift();
        if (!id) throw new Error('No more ids');
        return id;
      },
    });
  };

  beforeEach(() => {
    referencedIds = new Set();
    repository = createMockPhonicsRepository(undefined, { countReferences: (targets) => Promise.resolve(referenced(targets)) });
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

  /** The first bytes of an upload: a real header of its format, which the content check reads (Git Issue #149). */
  const HEADS: Record<string, number[]> = {
    'image/png': [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0],
    'image/jpeg': [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0],
    'image/webp': [0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
  };
  const ID3_HEAD = [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0];

  /** A temporary upload of the given type (the in-memory store reads it). */
  const upload = (mimeType: string): UploadedFile => {
    scratch ??= mkdtempSync(path.join(tmpdir(), 'cl-media-'));
    const file = path.join(scratch, `upload-${String(Date.now())}-${mimeType.replace('/', '-')}`);
    writeFileSync(file, 'bytes');
    return { field: 'file', path: file, size: 5, originalName: 'f', mimeType, head: new Uint8Array(HEADS[mimeType] ?? ID3_HEAD) };
  };

  const media = () =>
    createPhonicsMedia({
      repository,
      objects: createMemoryObjectStore(),
      service,
      // The library's side is in library.audio-versions.service.feature; here the row is written as it writes it.
      audioVersions: {
        upload: ({ assetType, assetId, soundId, dir }, file, type) =>
          createMockUnitOfWork().run(async (unit) => {
            const stored = { key: `${dir}/audio/v1.${type.extension}`, contentType: type.contentType, fingerprint: 'fp', bytes: file.size };
            await createPhonicsDraftTargets(repository, () => clock)[assetType].write(unit, assetId, 'audio', soundId, stored);
          }),
        adopt: () => Promise.resolve(),
      },
      now: () => clock,
    });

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
    await files.putSoundAudio(id, sound.id, upload('audio/mpeg'), BASE, EDITOR);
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
    result = await media().putSoundAudio(await graphemeId(text), await firstSound(text), upload('audio/mpeg'), base, EDITOR);
  });

  when(/^I create the word "(.*)" from the first sounds of "(.*)" and "(.*)" with the base "(.*)"$/, async (text: string, a: string, b: string, base: string) => {
    ids = ['aaaaaaaa-0000-4000-8000-000000000001'];
    result = await service.createWord({ languageCode: 'en', text, segments: [await firstSound(a), await firstSound(b)] }, base);
  });

  when(/^audio is uploaded for the word "(.*)" with the base "(.*)"$/, async (text: string, base: string) => {
    const word = await repository.findWordByText('en', text);
    if (!word) throw new Error(`No word ${text}`);
    result = await media().putWordAudio(word.id, upload('audio/mpeg'), base, EDITOR);
  });

  then(/^the result field "(.*)" should equal (.+)$/, (path: string, json: string) => {
    const value = path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], result);
    expect(value).toEqual(JSON.parse(json));
  });

  // Projections (spec 017) -------------------------------------------------------------------------------------

  let projected = new Map<string, Projected>();
  const reads: string[] = [];

  given(/^the phoneme "(.*)" in "(.*)" is relabelled "(.*)" with the IPA "(.*)"$/, async (label: string, code: string, to: string, ipa: string) => {
    expect(typeof (await repository.updatePhoneme((await phoneme(label, code)).id, { label: to, ipa }))).toBe('object');
  });

  given(/^the grapheme "(.*)" has an image and its sound has audio$/, async (text: string) => {
    const id = await graphemeId(text);
    expect(typeof (await repository.updateGrapheme(id, { imageKey: `graphemes/${id}/image.png`, imageType: 'image/png' }))).toBe('object');
    const sound = await firstSound(text);
    expect(typeof (await repository.updateSound(sound, { audioKey: `graphemes/${id}/sounds/${sound}/audio.mp3`, audioType: 'audio/mpeg' }))).toBe('object');
  });

  given(/^the grapheme "(.*)" has a second sound "(.*)" with the sort order (\d+)$/, async (text: string, label: string, order: string) => {
    ids = ['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002'];
    const created = await service.createPhoneme({ languageCode: 'en', label });
    const sound = await service.addSound(await graphemeId(text), { phonemeId: created.id }, BASE);
    await service.updateSound(await graphemeId(text), sound.id, { sortOrder: Number(order) }, BASE);
  });

  given(/^the word "(.*)" made of the sounds of (.*)$/, async (text: string, letters: string) => {
    const segments: string[] = [];
    for (const letter of letters.replace(/ and /g, ', ').split(', ').map((l) => l.replaceAll('"', ''))) segments.push(await firstSound(letter));
    await service.createWord({ languageCode: 'en', text, segments }, BASE);
  });

  given(/^the word "(.*)" has audio$/, async (text: string) => {
    const word = await repository.findWordByText('en', text);
    if (!word) throw new Error(`No word ${text}`);
    expect(typeof (await repository.updateWord(word.id, { audioKey: `words/${word.id}/audio.mp3`, audioType: 'audio/mpeg' }))).toBe('object');
  });

  given(/^the French grapheme "(.*)" with a sound, and the French word "(.*)" made of it$/, async (text: string, word: string) => {
    const grapheme = await service.createGrapheme({ languageCode: 'fr', text, notes: '' }, BASE);
    const created = await service.createPhoneme({ languageCode: 'fr', label: `/${text}/` });
    const sound = await service.addSound(grapheme.id, { phonemeId: created.id }, BASE);
    await service.createWord({ languageCode: 'fr', text: word, segments: [sound.id] }, BASE);
  });

  given('the repository reads are counted', () => {
    const counted = repository;
    const wrap = (name: keyof PhonicsRepository): void => {
      const original = counted[name] as (...args: unknown[]) => unknown;
      (counted as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        reads.push(name);
        return original(...args);
      };
    };
    for (const name of ['listGraphemes', 'listWords', 'listSounds', 'listPhonemes', 'listSegments', 'findGrapheme', 'findWord', 'findSound'] as const) wrap(name);
  });

  when(/^I project the references (\[.*\]) in "(.*)" with the base "(.*)"$/, async (json: string, code: string, base: string) => {
    projected = await projectReferences(repository, code, JSON.parse(json) as ReferenceTarget[], base);
  });

  then(/^the projection of "(.*)" should be exactly:$/, (key: string, json: string) => {
    const found = projected.get(key);
    if (!found || !('projection' in found)) throw new Error(`No projection for ${key}: ${JSON.stringify(found)}`);
    expect(JSON.stringify(found.projection)).toBe(JSON.stringify(JSON.parse(json)));
  });

  then(/^the projection field "(.*)" "(.*)" should equal "(.*)"$/, (key: string, name: string, value: string) => {
    const found = projected.get(key);
    if (!found || !('projection' in found)) throw new Error(`No projection for ${key}`);
    expect((found.projection as unknown as Record<string, unknown>)[name]).toBe(value);
  });

  then('the projections should be:', (rows: { reference: string; outcome: string }[]) => {
    expect(
      [...projected.entries()].map(([reference, value]) => ({ reference, outcome: 'problem' in value ? value.problem : 'projected' })),
    ).toEqual(rows);
  });

  then(/^each list of "(.*)" should have been read once and nothing looked up one by one$/, () => {
    expect([...reads].sort()).toEqual(['listGraphemes', 'listPhonemes', 'listSegments', 'listSounds', 'listWords']);
  });

  then(/^the grapheme "(.*)" should have been updated at "(.*)"$/, async (text: string, iso: string) => {
    expect((await repository.findGrapheme(await graphemeId(text)))?.updatedAt.toISOString()).toBe(iso);
  });
  // Spec 017: the reference guard -----------------------------------------------------------------------------

  given(/^the apps feature says the grapheme "(.*)" is referenced$/, async (text: string) => {
    referencedIds.add(await graphemeId(text));
  });

  when(/^I try to delete the grapheme "(.*)"$/, async (text: string) => {
    const id = await graphemeId(text);
    thrown = await captureError(() => service.deleteGrapheme(id));
  });

  when(/^I try to delete the sound of the grapheme "(.*)"$/, async (text: string) => {
    const id = await graphemeId(text);
    const [sound] = await repository.listSounds([id]);
    thrown = await captureError(() => service.deleteSound(id, sound?.id ?? ''));
  });

  then(/^the grapheme "(.*)" should still exist$/, async (text: string) => {
    expect(await repository.findGraphemeByText('en', text)).toBeDefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.service.feature'))], [steps]);
