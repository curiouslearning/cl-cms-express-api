import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import { BatchError, createMockUnitOfWork, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import type { AppError } from '@/shared/http/errors';
import type { UploadedFile } from '@/shared/http/multipart';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import { createMockAudioVersionsRepository } from '../library.audio-versions.repository.mock';
import type { AudioVersionsRepository } from '../library.audio-versions.repository';
import { createAudioVersionsService } from '../library.audio-versions.service';
import { createMockMediaDraftsRepository } from '../library.media-drafts.repository.mock';
import type { MediaDraftsRepository } from '../library.media-drafts.repository';
import { createMediaDraftsService, type MediaDraft, type MediaDraftsService, type MediaDraftWriteTarget } from '../library.media-drafts.service';

const MP3 = Buffer.from('ID3\u0003\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000', 'latin1');
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WAVEfmt ')]);

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: MediaDraftsService;
  let repository: MediaDraftsRepository;
  let objects: ObjectStore;
  let versions: AudioVersionsRepository;
  let words: Map<string, string | null>;
  let touches: string[];
  let registryFails: boolean;
  let insertFails: boolean;
  let commitInDoubt: boolean;
  let answerLost: boolean;
  let deleteOnInsert: string | undefined;
  let draft: MediaDraft;
  let earlier: MediaDraft | undefined;
  let refused: unknown;
  const dir = mkdtempSync(join(tmpdir(), 'media-drafts-'));
  let n = 0;

  const upload = (mimeType: string, bytes: Buffer): UploadedFile => {
    const path = join(dir, `f${String((n += 1))}`);
    writeFileSync(path, bytes);
    return { field: 'file', path, size: bytes.length, originalName: 'f', mimeType, head: new Uint8Array(bytes.subarray(0, 16)) };
  };
  const fileFor = (text: string): UploadedFile => {
    if (text === 'an "audio/mpeg" recording of 0 bytes') return upload('audio/mpeg', Buffer.alloc(0));
    if (text === 'a "text/plain" recording') return upload('text/plain', MP3);
    if (text === 'an "audio/wav" file with mp3 bytes') return upload('audio/wav', MP3);
    if (text === 'an "audio/wav" recording') return upload('audio/wav', WAV);
    return upload('audio/mpeg', MP3);
  };
  const wordTarget: MediaDraftWriteTarget = {
    servedKey: (id) => Promise.resolve(words.has(id) ? (words.get(id) ?? null) : undefined),
    servedAudio: (id) => {
      const key = words.get(id) ?? null;
      return Promise.resolve(key === null ? [] : [{ soundId: null, languageCode: 'en', key, contentType: 'audio/mpeg', fingerprint: `fp ${key}`, bytes: null }]);
    },
    write: (unit, id, _field, _sound, stored) => {
      if (!words.has(id)) return Promise.reject(new BatchError(0, 'not-found'));
      const before = words.get(id) ?? null;
      (unit as unknown as { undo: (() => void)[] }).undo.push(() => words.set(id, before));
      words.set(id, stored.key);
      return Promise.resolve({ text: id, contentFingerprint: 'c', audioFingerprint: stored.fingerprint });
    },
  };
  const registry = {
    touch: (_unit: UnitHandle, id: string) => (registryFails ? Promise.reject(new Error('the registry write failed')) : Promise.resolve(void touches.push(id))),
  } as unknown as AssetRegistryWriter<UnitHandle>;
  const attempt = async (run: () => Promise<unknown>): Promise<void> => {
    refused = undefined;
    try {
      await run();
    } catch (error: unknown) {
      refused = error;
    }
  };
  const current = async () => {
    const row = await repository.find(draft.id);
    if (!row) throw new Error('No draft');
    return row;
  };

  given(/^a media drafts service with the word "(.*)" serving "(.*)"$/, async (id: string, key: string) => {
    objects = createMemoryObjectStore();
    await objects.putBytes(key, MP3, 'audio/mpeg');
    const store = createMockMediaDraftsRepository();
    repository = {
      ...store,
      insert: async (row, unit) => {
        if (insertFails) throw new Error('the drafts table write failed');
        const result = await store.insert(row, unit);
        // The person's delete lands between the draft's checks and its insert being seen.
        if (deleteOnInsert !== undefined) words.delete(deleteOnInsert);
        return result;
      },
    };
    words = new Map([[id, key]]);
    touches = [];
    registryFails = false;
    insertFails = false;
    commitInDoubt = false;
    answerLost = false;
    deleteOnInsert = undefined;
    earlier = undefined;
    const unrelated = { servedKey: () => Promise.resolve(undefined), servedAudio: () => Promise.resolve([]), write: () => Promise.reject(new BatchError(0, 'not-found')) };
    versions = createMockAudioVersionsRepository();
    const units = createMockUnitOfWork();
    const unitOfWork: UnitOfWork = {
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
    };
    const shared = { objects, unitOfWork, registry, targets: { word: wordTarget, grapheme: unrelated, syllable: unrelated, sentence: unrelated } };
    service = createMediaDraftsService({ ...shared, repository, versions: createAudioVersionsService({ ...shared, repository: versions, findAsset: () => Promise.resolve(undefined), soundAudioOf: () => Promise.resolve(undefined), acceptedDraft: () => Promise.resolve(undefined) }) });
  });

  const propose = async (by: string, file: string, word: string): Promise<void> => {
    earlier = draft;
    await attempt(async () => {
      draft = await service.propose({ assetType: 'word', assetId: word, field: 'audio', soundId: null, languageCode: 'en', dir: `words/${word}` }, fileFor(file), { email: by, credential: 'bearer' });
    });
  };
  given(/^"(.*)" proposed (.*) for the word "(.*)"$/, async (by: string, file: string, word: string) => {
    await propose(by, file, word);
    expect(refused).toBeUndefined();
  });
  // The service takes a picture for any asset; which assets have one is their routes' rule.
  given(/^"(.*)" sent a picture as a draft of the word "(.*)"$/, async (by: string, word: string) => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    draft = await service.propose({ assetType: 'word', assetId: word, field: 'image', soundId: null, languageCode: 'en', dir: `words/${word}` }, upload('image/png', png), { email: by, credential: 'bearer' });
  });
  when(/^"(.*)" proposes (.*) for the word "(.*)"$/, propose);

  then(/^the draft should be "(.*)", created by "(.*)", for the "(.*)" of the word "(.*)"$/, (status: string, by: string, field: string, word: string) => {
    expect(refused).toBeUndefined();
    expect(draft).toMatchObject({ status, createdBy: by, field, assetType: 'word', assetId: word, soundId: null, fileUrl: `/api/library/media-drafts/${draft.id}/file` });
  });
  then(/^the draft's file should be stored under "(.*)"$/, async (prefix: string) => {
    const row = await current();
    expect(row.objectKey.startsWith(prefix)).toBe(true);
    expect(await objects.exists(row.objectKey)).toBe(true);
  });
  then(/^the word "(.*)" should serve "(.*)"$/, (word: string, key: string) => {
    expect(words.get(word)).toBe(key);
  });
  then(/^the proposal should be refused with (\d+)$/, (status: string) => {
    expect((refused as AppError).status).toBe(Number(status));
  });
  then('no draft file should be stored', async () => {
    expect(await objects.list('words/w1/drafts/')).toEqual([]);
    expect(await repository.listPending(['w1'])).toEqual([]);
  });
  then('the earlier draft should be "superseded" and its file removed', async () => {
    const row = await repository.find(earlier?.id ?? '');
    expect(row?.status).toBe('superseded');
    expect(await objects.exists(row?.objectKey ?? '')).toBe(false);
  });
  then(/^the word "(.*)" should have (\d+) pending drafts?$/, async (word: string, count: string) => {
    expect(await service.pending([word])).toHaveLength(Number(count));
  });

  const accept = (by: string) => attempt(() => service.accept(draft.id, { email: by, credential: 'session' }));
  const discard = (by: string) => attempt(() => service.discard(draft.id, { email: by, credential: 'session' }));
  when(/^"(.*)" accepts the draft$/, accept);
  given(/^"(.*)" discards the draft$/, discard);
  when(/^"(.*)" tries to (accept|discard) the draft$/, (by: string, verb: string) => (verb === 'accept' ? accept(by) : discard(by)));
  given('the registry fails to write', () => {
    registryFails = true;
  });
  given(/^the word "(.*)" is deleted$/, (word: string) => {
    words.delete(word);
  });
  given('the drafts table fails to write', () => {
    insertFails = true;
  });
  given('the connection is lost once the next draft is committed', () => {
    answerLost = true;
  });
  given('the connection is lost while the next draft is committed', () => {
    commitInDoubt = true;
  });
  then('it should be refused as the connection was lost', () => {
    expect((refused as Error).message).toBe('the connection was lost');
  });
  then('1 draft file should be stored', async () => {
    expect(await objects.list('words/w1/drafts/')).toHaveLength(1);
  });
  given(/^the word "(.*)" is deleted once its draft is checked$/, (word: string) => {
    deleteOnInsert = word;
  });
  then("it should be refused with the drafts table's error", () => {
    expect((refused as Error).message).toBe('the drafts table write failed');
  });

  then(/^the draft should be "(.*)", reviewed by "(.*)"$/, async (status: string, by: string) => {
    expect(refused).toBeUndefined();
    expect(await current()).toMatchObject({ status, reviewedBy: by });
  });
  then(/^the draft should be "(.*)", not reviewed$/, async (status: string) => {
    expect(await current()).toMatchObject({ status, reviewedBy: null, reviewedAt: null });
  });
  then(/^the word "(.*)" should serve the draft's file$/, async (word: string) => {
    expect(words.get(word)).toBe((await current()).objectKey);
  });
  then(/^the registry entry of "(.*)" should have been touched once$/, (word: string) => {
    expect(touches).toEqual([word]);
  });
  then(/^the versions of the word "(.*)" should be:$/, async (word: string, rows: Record<string, string>[]) => {
    const draftKey = (await current()).objectKey;
    const stored = await versions.listFor(word);
    for (const { objectKey } of stored) expect(await objects.exists(objectKey)).toBe(true);
    expect(
      stored.map((row) => ({
        version: String(row.version),
        current: String(row.objectKey === words.get(word)),
        uploadedBy: row.uploadedBy ?? '',
        file: row.objectKey === draftKey ? "the draft's" : row.objectKey,
      })),
    ).toEqual(rows);
  });
  then(/^the word "(.*)" should have no versions$/, async (word: string) => {
    expect(await versions.listFor(word)).toEqual([]);
  });
  then(/^"(.*)" should be removed from the store$/, async (key: string) => {
    expect(await objects.exists(key)).toBe(false);
  });
  then('it should be refused with the registry\'s error', () => {
    expect((refused as Error).message).toBe('the registry write failed');
  });
  then(/^it should be refused with (\d+)$/, (status: string) => {
    expect((refused as AppError).status).toBe(Number(status));
  });
  then("the draft's file should be removed from the store", async () => {
    expect(await objects.exists((await current().catch(() => undefined))?.objectKey ?? `words/w1/drafts/${draft.id}.mp3`)).toBe(false);
  });
  then(/^the draft's file should be fetched with the type "(.*)"$/, async (type: string) => {
    const file = await service.file(draft.id);
    expect(file.contentType).toBe(type);
    expect(Buffer.from(file.bytes).equals(MP3)).toBe(true);
  });
  then(/^fetching the draft's file should be refused with (\d+)$/, async (status: string) => {
    await attempt(() => service.file(draft.id));
    expect((refused as AppError).status).toBe(Number(status));
  });
  when(/^the drafts of the word "(.*)" are forgotten$/, (word: string) => service.forget(word));
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.media-drafts.service.feature'))], [steps]);
