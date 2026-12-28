import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import { fileFingerprint } from '@/shared/data/fingerprint';
import { asMockUnit, BatchError, createMockUnitOfWork, type UnitHandle } from '@/shared/data/unit-of-work';
import type { AppError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import { createMockAudioVersionsRepository } from '../library.audio-versions.repository.mock';
import { createAudioVersionsService, type AudioVersion, type AudioVersionsService, type ServedAudio } from '../library.audio-versions.service';
import type { MediaDraftWriteTarget } from '../library.media-drafts.service';

const bytesOf = (name: string): Buffer => Buffer.from(`ID3 ${name}`);
const MP3 = { contentType: 'audio/mpeg', extension: 'mp3' };
const OLD_KEY = 'words/w1/audio.mp3';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: AudioVersionsService;
  let objects: ObjectStore;
  let words: Map<string, ServedAudio | null>;
  let touches: string[];
  let registryFails: boolean;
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

  given(/^an audio versions service with the word "(.*)" serving nothing$/, (id: string) => {
    objects = createMemoryObjectStore();
    words = new Map([[id, null]]);
    touches = [];
    registryFails = false;
    const registry = {
      touch: (_unit: UnitHandle, touched: string) => (registryFails ? Promise.reject(new Error('the registry write failed')) : Promise.resolve(void touches.push(touched))),
    } as unknown as AssetRegistryWriter<UnitHandle>;
    service = createAudioVersionsService({
      repository: createMockAudioVersionsRepository(),
      objects,
      unitOfWork: createMockUnitOfWork(),
      registry,
      targets: { word: target, grapheme: target, syllable: target, sentence: target },
      findAsset: (asset) => Promise.resolve(asset === id ? { assetType: 'word' } : undefined),
      soundAudioOf: () => Promise.resolve(undefined),
    });
  });

  /** A file written in place and the word's row pointing at it, with no version recorded. */
  const writeInPlace = async (name: string, id: string): Promise<void> => {
    const { size, checksum } = await objects.putFile(OLD_KEY, upload(name).path, MP3.contentType);
    words.set(id, { soundId: null, languageCode: 'en', key: OLD_KEY, contentType: MP3.contentType, bytes: size, fingerprint: fileFingerprint('audio', { key: OLD_KEY, contentType: MP3.contentType, size, checksum }) });
  };
  given(/^the word "(.*)" serves the recording "(.*)" that nothing recorded$/, (id: string, name: string) => writeInPlace(name, id));
  given(/^the previous image writes the recording "(.*)" in the same file of the word "(.*)"$/, writeInPlace);
  given('the registry fails to write', () => {
    registryFails = true;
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
  then(/^the file of version (\d+) of "(.*)" should be refused with (\d+)$/, async (version: string, id: string, status: string) => {
    const { id: versionId } = await versionOf(id, version);
    await attempt(() => service.file(versionId));
    expect((refused as AppError).status).toBe(Number(status));
  });
  then(/^the file of version (\d+) of "(.*)" should be the recording "(.*)"$/, async (version: string, id: string, name: string) => {
    expect(await nameIn(await versionOf(id, version))).toBe(name);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.audio-versions.service.feature'))], [steps]);
