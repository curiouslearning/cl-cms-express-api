import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter, SoundAudio } from '@/shared/data/asset-registry';
import { fileFingerprint, graphemeAudioFingerprint, legacyFileFingerprint } from '@/shared/data/fingerprint';
import { asMockUnit, BatchError, createMockUnitOfWork, type UnitHandle } from '@/shared/data/unit-of-work';
import type { AppError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import { createMockAudioVersionsRepository } from '../library.audio-versions.repository.mock';
import { createAudioVersionsService, type AudioVersion, type AudioVersionsService, type ServedAudio, type SnapshotAudioVersions } from '../library.audio-versions.service';
import type { MediaDraftWriteTarget } from '../library.media-drafts.service';

const bytesOf = (name: string): Buffer => Buffer.from(`ID3 ${name}`);
const MP3 = { contentType: 'audio/mpeg', extension: 'mp3' };
const OLD_KEY = 'words/w1/audio.mp3';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: AudioVersionsService;
  let objects: ObjectStore;
  let words: Map<string, ServedAudio | null>;
  let sounds: Map<string, ServedAudio | null>;
  let kept: Map<string, readonly SoundAudio[]>;
  let snapshot: string | null;
  let answer: SnapshotAudioVersions;
  let touches: string[];
  let draft: { createdBy: string; createdAt: Date; note: string } | undefined;
  let registryFails: boolean;
  let commitInDoubt: boolean;
  let answerLost: boolean;
  let md5: boolean;
  let refused: unknown;
  let dir: string;
  let n = 0;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'audio-versions-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const upload = (name: string): UploadedFile => {
    const path = join(dir, `f${String((n += 1))}`);
    const bytes = bytesOf(name);
    writeFileSync(path, bytes);
    return { field: 'file', path, size: bytes.length, originalName: 'f', mimeType: 'audio/mpeg', head: new Uint8Array(bytes.subarray(0, 16)) };
  };
  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    refused = undefined;
    try {
      await run();
    } catch (error: unknown) {
      refused = error;
    }
  };
  const target: MediaDraftWriteTarget = {
    servedKey: (id) => Promise.resolve(words.has(id) ? (words.get(id)?.key ?? null) : undefined),
    servedAudio: (id) => Promise.resolve([words.get(id)].flatMap((audio) => (audio ? [audio] : []))),
    write: (unit, id, _field, soundId, stored) => {
      const before = words.get(id);
      if (before === undefined) return Promise.reject(new BatchError(0, 'not-found'));
      asMockUnit(unit).undo.push(() => words.set(id, before));
      words.set(id, { ...stored, soundId, languageCode: 'en' });
      return Promise.resolve({ text: id, contentFingerprint: 'c', audioFingerprint: stored.fingerprint });
    },
  };

  /** The one letter, "g1": its sounds in the order of the map. */
  const letter: MediaDraftWriteTarget = {
    servedKey: (_id, _field, soundId) => Promise.resolve(sounds.get(soundId ?? '')?.key ?? null),
    servedAudio: () => Promise.resolve([...sounds.values()].flatMap((audio) => (audio ? [audio] : []))),
    sounds: () => Promise.resolve([...sounds].map(([soundId, audio]) => ({ soundId, fingerprint: audio?.fingerprint ?? null }))),
    write: (_unit, id, _field, soundId, stored) => {
      sounds.set(soundId ?? '', { ...stored, soundId, languageCode: 'en' });
      return Promise.resolve({ text: id, contentFingerprint: 'c', audioFingerprint: null });
    },
  };

  given(/^an audio versions service with the word "(.*)" serving nothing$/, (id: string) => {
    const store = createMemoryObjectStore();
    md5 = false;
    objects = {
      ...store,
      putFile: async (key, path, contentType) => {
        const put = await store.putFile(key, path, contentType);
        return md5 ? { ...put, checksum: `md5:${createHash('md5').update(readFileSync(path)).digest('hex')}` } : put;
      },
    };
    words = new Map([[id, null]]);
    sounds = new Map();
    kept = new Map();
    touches = [];
    draft = undefined;
    registryFails = false;
    commitInDoubt = false;
    answerLost = false;
    const registry = {
      touch: (_unit: UnitHandle, touched: string) => (registryFails ? Promise.reject(new Error('the registry write failed')) : Promise.resolve(void touches.push(touched))),
      keepSoundAudio: (_unit: UnitHandle, set: { audioFingerprint: string; soundAudio: readonly SoundAudio[] }) => Promise.resolve(void kept.set(set.audioFingerprint, set.soundAudio)),
    } as unknown as AssetRegistryWriter<UnitHandle>;
    const units = createMockUnitOfWork();
    service = createAudioVersionsService({
      repository: createMockAudioVersionsRepository(),
      objects,
      unitOfWork: {
        // In doubt: the work is done, the commit is not seen (undone here), and the caller gets the connection's error.
        // `answerLost`: committed, and seen.
        run: async (work, options) => {
          const result = await units.run(async (unit) => {
            const done = await work(unit);
            if (commitInDoubt) throw new Error('the connection was lost');
            return done;
          }, options);
          if (answerLost) {
            answerLost = false;
            throw new Error('the connection was lost');
          }
          return result;
        },
      },
      registry,
      targets: { word: target, grapheme: letter, syllable: target, sentence: target },
      findAsset: (asset) => Promise.resolve(asset === id ? { assetType: 'word' } : asset === 'g1' ? { assetType: 'grapheme' } : undefined),
      soundAudioOf: (fingerprint) => Promise.resolve(kept.get(fingerprint)?.map((one) => ({ ...one }))),
      acceptedDraft: (key) => Promise.resolve(key === OLD_KEY ? draft : undefined),
    });
  });

  /** A file written in place and the word's row pointing at it, with no version recorded. */
  const writeInPlace = async (name: string, id: string): Promise<void> => {
    const { size, checksum } = await objects.putFile(OLD_KEY, upload(name).path, MP3.contentType);
    words.set(id, { soundId: null, languageCode: 'en', key: OLD_KEY, contentType: MP3.contentType, bytes: size, fingerprint: fileFingerprint('audio', { key: OLD_KEY, contentType: MP3.contentType, size, checksum }) });
  };
  given(/^the word "(.*)" serves the recording "(.*)" that nothing recorded$/, (id: string, name: string) => writeInPlace(name, id));
  given(/^the previous image writes the recording "(.*)" in the same file of the word "(.*)"$/, writeInPlace);
  given(/^the store reports (sha256|md5) checksums$/, (kind: string) => {
    md5 = kind === 'md5';
  });
  given(/^the word "(.*)" serves the recording "(.*)" from before fingerprints$/, async (id: string, name: string) => {
    await writeInPlace(name, id);
    const served = words.get(id);
    if (served) words.set(id, { ...served, bytes: null, fingerprint: legacyFileFingerprint(served.key, served.contentType, new Date('2026-01-05T00:00:00.000Z')) });
  });
  const writeSoundInPlace = async (name: string, soundId: string): Promise<void> => {
    const key = `graphemes/g1/sounds/${soundId}/audio.mp3`;
    const { size, checksum } = await objects.putFile(key, upload(name).path, MP3.contentType);
    sounds.set(soundId, { soundId, languageCode: 'en', key, contentType: MP3.contentType, bytes: size, fingerprint: fileFingerprint('audio', { key, contentType: MP3.contentType, size, checksum }) });
  };
  given(/^the letter "g1" whose sounds "([^"]*)" serve the recordings "([^"]*)" that nothing recorded$/, async (ids: string, names: string) => {
    const recordings = names.split(', ');
    for (const [index, soundId] of ids.split(', ').entries()) {
      const name = recordings[index] ?? '-';
      if (name === '-') sounds.set(soundId, null);
      else await writeSoundInPlace(name, soundId);
    }
  });
  when(/^the sound "([^"]*)" of the letter "g1" is removed$/, (soundId: string) => {
    sounds.delete(soundId);
  });
  then(/^the versions of the letter should be "([^"]*)"$/, async (expected: string) => {
    expect((await service.list('g1', true)).map((version) => `${version.soundId ?? '-'} ${String(version.version)}`).join(', ')).toBe(expected);
  });
  given(/^the sounds "([^"]*)" of the letter "g1" were recorded over before versions were kept$/, async (ids: string) => {
    for (const soundId of ids.split(', ')) await writeSoundInPlace('over', soundId);
  });
  given(/^a snapshot of the letter "g1" was taken(, which kept what its audio is made of)?$/, (keeps: string | undefined) => {
    snapshot = graphemeAudioFingerprint([...sounds.values()].map((audio) => audio?.fingerprint ?? null));
    if (keeps !== undefined) kept.set(snapshot ?? '', [...sounds].flatMap(([soundId, audio]) => (audio ? [{ soundId, fingerprint: audio.fingerprint }] : [])));
  });
  then(/^it should say that the recordings of the sounds "([^"]*)" were not kept$/, (expected: string) => {
    expect(answer.notKept.join(', ')).toBe(expected);
  });
  when(/^the letter "g1" is (settled before a removal|given a new recording)$/, (moment: string) =>
    moment === 'given a new recording'
      ? service.upload({ assetType: 'grapheme', assetId: 'g1', soundId: 's1', languageCode: 'en', dir: 'graphemes/g1/sounds/s1' }, upload('new'), MP3, { email: 'ed@example.org' })
      : service.adopt('grapheme', 'g1'),
  );
  then(/^the snapshot of the letter should lead to the recordings "([^"]*)"$/, async (expected: string) => {
    answer = await service.ofSnapshotItem({ assetId: 'g1', assetType: 'grapheme', audioFingerprint: snapshot }, true);
    const found: string[] = [];
    for (const version of answer.versions) found.push(`${version.soundId ?? '-'} ${await nameIn(version)}`);
    expect(found.join(', ')).toBe(expected);
  });
  given('the connection is lost once the next write is committed', () => {
    answerLost = true;
  });
  given('the connection is lost while the next write is committed', () => {
    commitInDoubt = true;
  });
  given('the registry fails to write', () => {
    registryFails = true;
  });
  given(/^an accepted draft of "([^"]*)" with the note "([^"]*)" put that recording in place$/, (createdBy: string, note: string) => {
    draft = { createdBy, createdAt: new Date('2026-12-22T10:00:00.000Z'), note };
  });
  given(/^the word "(.*)" is deleted$/, (id: string) => {
    words.delete(id);
  });

  when(/^"([^"]*)" uploads the recording "([^"]*)" to the word "([^"]*)"$/, (email: string, name: string, id: string) =>
    attempt(() => service.upload({ assetType: 'word', assetId: id, soundId: null, languageCode: 'en', dir: `words/${id}` }, upload(name), MP3, { email })),
  );
  when(/^"([^"]*)" uploads the recording "([^"]*)" to the word "([^"]*)" with the note "([^"]*)"$/, (email: string, name: string, id: string, note: string) =>
    attempt(() => service.upload({ assetType: 'word', assetId: id, soundId: null, languageCode: 'en', dir: `words/${id}` }, upload(name), MP3, { email }, note)),
  );
  when(/^the versions of "(.*)" are (listed|settled before a removal)$/, (id: string, action: string) =>
    attempt(() => (action === 'listed' ? service.list(id, true) : service.adopt('word', id))),
  );
  when(/^the recordings of a snapshot of "(.*)" whose recording was not kept are listed$/, (id: string) =>
    attempt(() => service.ofSnapshotItem({ assetId: id, assetType: 'word', audioFingerprint: 'gone' }, true)),
  );
  when(/^the file of the version "(.*)" is read$/, (id: string) => attempt(() => service.file(id)));

  const nameIn = async (version: AudioVersion): Promise<string> => {
    const file = await service.file(version.id);
    expect(file.contentType).toBe('audio/mpeg');
    return Buffer.from(file.bytes).toString().slice(4);
  };
  then(/^the versions of "(.*)" should be:$/, async (id: string, rows: Record<string, string>[]) => {
    const versions = await service.list(id, true);
    const shown = [];
    for (const version of versions) {
      expect(version).toMatchObject({ assetId: id, assetType: 'word', soundId: null, fileUrl: `/api/library/audio-versions/${version.id}/file` });
      // When and by whom are known together.
      expect(version.uploadedAt === null).toBe(version.uploadedBy === null);
      const file = await nameIn(version);
      expect(version.bytes).toBe(bytesOf(file).length);
      shown.push({ version: String(version.version), current: String(version.current), file, uploadedBy: version.uploadedBy ?? '', note: version.note ?? '' });
    }
    expect(shown).toEqual(rows);
  });
  then(/^the versions of "(.*)" for a caller who is not an editor should name no uploader$/, async (id: string) => {
    expect((await service.list(id, false)).map((version) => version.uploadedBy)).toEqual([null]);
  });
  then(/^the word "(.*)" should serve the recording "(.*)"$/, async (id: string, name: string) => {
    const object = await objects.get(words.get(id)?.key ?? '');
    expect(Buffer.from(object?.bytes ?? []).equals(bytesOf(name))).toBe(true);
  });
  then(/^each version of "(.*)" should have its file under its own id$/, async (id: string) => {
    const versions = await service.list(id, true);
    expect((await objects.list(`words/${id}/audio/`)).sort()).toEqual(versions.map((version) => `words/${id}/audio/${version.id}.mp3`).sort());
  });
  then(/^the registry entry of "(.*)" should have been touched (\d+) times$/, (id: string, times: string) => {
    expect(touches).toEqual(Array.from({ length: Number(times) }, () => id));
  });
  then(/^it should fail with "(.*)"$/, (message: string) => {
    expect((refused as Error).message).toBe(message);
  });
  then(/^it should be refused with (\d+)$/, (status: string) => {
    expect((refused as AppError).status).toBe(Number(status));
  });
  then(/^the store should hold (\d+) files?$/, async (count: string) => {
    expect(await objects.list('words/')).toHaveLength(Number(count));
  });
  const versionOf = async (id: string, version: string): Promise<AudioVersion> => {
    const found = (await service.list(id, true)).find((one) => one.version === Number(version));
    if (!found) throw new Error(`No version ${version} of ${id}`);
    return found;
  };
  when(/^the bytes of the file the word "(.*)" serves are changed in the store$/, async (id: string) => {
    await objects.putBytes(words.get(id)?.key ?? '', bytesOf('changed'), MP3.contentType);
  });
  then(/^the file of version (\d+) of "(.*)" should be refused with (\d+)$/, async (version: string, id: string, status: string) => {
    const { id: versionId } = await versionOf(id, version);
    await attempt(() => service.file(versionId));
    expect((refused as AppError).status).toBe(Number(status));
  });
  then(/^the current version of "([^"]*)" should be (\d+) of (\d+)$/, async (id: string, current: string, count: string) => {
    const versions = await service.list(id, true);
    expect(versions).toHaveLength(Number(count));
    expect(versions.filter((version) => version.current).map((version) => version.version)).toEqual([Number(current)]);
  });
  then(/^the file of version (\d+) of "(.*)" should be the recording "(.*)"$/, async (version: string, id: string, name: string) => {
    expect(await nameIn(await versionOf(id, version))).toBe(name);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.audio-versions.service.feature'))], [steps]);
