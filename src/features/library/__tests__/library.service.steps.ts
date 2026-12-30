import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetType } from '@/shared/data/asset-registry';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createLibraryReadService, type LibraryReadService } from '../library.read.service';
import type { LibraryItemsPage, LibraryPage, PendingMediaDraft } from '../library.types';
import type { AssetSource, SourceItem } from '../library.source';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: LibraryReadService;
  let page: LibraryPage;
  let summary: Awaited<ReturnType<LibraryReadService['summary']>>;
  let thrown: unknown;
  let listCalls = 0;
  let opened: Awaited<ReturnType<LibraryReadService['open']>>;
  let openedCalls = 0;
  /** Reads of the sources, the registry and the app index, to tell what an opened library's lists read. */
  let reads = 0;
  let openedListReads = 0;
  let reviewReads = 0;
  let reviewsOf: string[] = [];
  let registry: ReturnType<typeof createMockRegistry>;
  let lost: string | undefined;
  let deletedMeanwhile: string | undefined;
  const idOf = new Map<string, string>();
  let items: SourceItem[] = [];
  let mediaDrafts: PendingMediaDraft[] = [];

  const list = async (type: string, extra: Partial<Parameters<LibraryReadService['list']>[0]> = {}): Promise<LibraryPage> =>
    service.list({ language: 'en', type: type as AssetType, sort: 'text', limit: 50, offset: 0, ...extra });

  given(/^a library with these registered assets in "(.*)":$/, async (language: string, rows: Record<string, string>[]) => {
    registry = createMockRegistry();
    items = [];
    mediaDrafts = [];
    reviewReads = 0;
    reviewsOf = [];
    lost = undefined;
    deletedMeanwhile = undefined;
    const unit = { undo: [] };
    for (const row of rows) {
      const type = row['type'] as AssetType;
      const at = new Date(row['updated'] ?? '');
      // The ids are UUID-like text here; the registry treats them as opaque.
      const id = row['id'] ?? '';
      idOf.set(id, id);
      await registry.writer.register(unit, { id, languageCode: language, type, text: row['text'] ?? '', contentFingerprint: 'c', audioFingerprint: null, at });
      items.push({
        asset: {
          id,
          type,
          languageCode: language,
          text: row['text'] ?? '',
          gloss: row['gloss'] ? (row['gloss'] ?? null) : null,
          tags: row['tags'] ? (row['tags'] ?? '').split(', ') : [],
          pronunciation: null,
          audioState: row['audio'] === 'linked' ? 'linked' : 'missing',
          audioUrl: null,
          soundsWithAudio: null,
          soundsTotal: null,
          files: { bytes: 0, unknown: 0 },
          targets: [],
        },
        detail: type === 'word' ? { type: 'word', segments: [] } : { type: 'sentence' },
      });
    }
    const source: AssetSource = {
      types: ['word', 'sentence'],
      list: (code) => {
        listCalls += 1;
        reads += 1;
        return Promise.resolve(items.filter((item) => item.asset.languageCode === code));
      },
      find: async (id) => {
        if (id === deletedMeanwhile) await registry.writer.retire({ undo: [] }, id, new Date());
        return id === lost || id === deletedMeanwhile ? undefined : items.find((item) => item.asset.id === id);
      },
    };
    const repository = registry.repository;
    service = createLibraryReadService({
      registry: {
        ...repository,
        listAssets: (code) => {
          reads += 1;
          return repository.listAssets(code);
        },
      },
      sources: [source],
      references: {
        usages: () => Promise.resolve([]),
        targetApps: () => {
          reads += 1;
          return Promise.resolve([]);
        },
        appExists: () => Promise.resolve(true),
      },
      pendingMediaDrafts: (ids) => Promise.resolve(mediaDrafts.filter((draft) => ids.includes(draft.assetId))),
      pendingMediaDraftCounts: () => Promise.resolve(new Map(mediaDrafts.map(({ assetId }) => [assetId, mediaDrafts.filter((draft) => draft.assetId === assetId).length]))),
      currentReviews: () => {
        reviewReads += 1;
        return Promise.resolve(new Map());
      },
      currentReview: (id) => {
        reviewsOf.push(id);
        return Promise.resolve(undefined);
      },
    });
  });

  /** Registers one more unrecorded asset of English, with its detail. */
  const add = async (type: AssetType, id: string, text: string, detail: SourceItem['detail'], linked = false): Promise<void> => {
    await registry.writer.register({ undo: [] }, { id, languageCode: 'en', type, text, contentFingerprint: 'c', audioFingerprint: null, at: new Date(0) });
    const asset = { gloss: null, tags: [], pronunciation: null, audioUrl: null, soundsWithAudio: null, soundsTotal: null, files: { bytes: 0, unknown: 0 }, targets: [] };
    items.push({ asset: { ...asset, id, type, languageCode: 'en', text, audioState: linked ? 'linked' : 'missing' }, detail });
  };
  const phonemeText = new Map<string, string>();
  given(/^the phonemes "(.*)" and the UI text "(.*)", none with audio$/, async (phonemes: string, uiText: string) => {
    for (const phoneme of phonemes.split(', ')) {
      const [id = '', text = ''] = phoneme.split(' ');
      phonemeText.set(id, text);
      await add('phoneme', id, text, { type: 'phoneme', ipa: null, sounds: [] });
    }
    await add('ui_text', uiText, uiText, { type: 'ui_text' });
  });
  given(/^the letter "(.*)" with the sounds:$/, async (letter: string, rows: Record<string, string>[]) => {
    const sounds = rows.map((row, sortOrder) => ({
      id: row['id'] ?? '',
      graphemeId: letter,
      graphemeText: letter,
      phoneme: { id: row['phoneme'] ?? '', label: phonemeText.get(row['phoneme'] ?? '') ?? '', ipa: null },
      hasAudio: row['audio'] === 'yes',
      audioUrl: null,
      sortOrder,
    }));
    await add('grapheme', letter, letter, { type: 'grapheme', notes: '', hasImage: false, sounds }, sounds.every((sound) => sound.hasAudio));
  });
  given('these media drafts wait for review:', (rows: Record<string, string>[]) => {
    mediaDrafts = rows.map((row) => ({ assetId: row['asset'] ?? '', field: row['field'], soundId: row['sound'] === '' ? null : row['sound'] }) as PendingMediaDraft);
  });
  then('its items to record, with the recordings waiting for review, should be:', async (rows: Record<string, string>[]) => {
    const found = (await opened.toRecord()).map(({ id, key, pendingDraft, sounds }) => ({
      item: `${id} ${key}`,
      draft: pendingDraft === null ? '' : pendingDraft ? 'yes' : 'no',
      sounds: (sounds ?? []).map((sound) => `${sound.id} ${String(sound.phonemeKey)} ${sound.phoneme.label}${sound.pendingDraft ? ' waiting' : ''}`).join(', '),
    }));
    expect(found).toEqual(rows);
  });

  given(/^the registry row of "(.*)" is retired$/, async (id: string) => {
    await registry.writer.retire({ undo: [] }, id, new Date());
  });

  given(/^"(.*)" is deleted while the sources are asked for it$/, (id: string) => {
    deletedMeanwhile = id;
  });
  given(/^the sources do not have "(.*)"$/, (id: string) => {
    lost = id;
  });
  then(/^"(.*)" should have no content marker$/, async (id: string) => {
    expect(await service.contentMarker(id)).toBeNull();
  });
  when(/^I try to read the content marker of "(.*)"$/, async (id: string) => {
    thrown = await captureError(() => service.contentMarker(id));
  });

  when(/^I list the "(.*)" assets$/, async (type: string) => {
    page = await list(type);
  });
  when(/^I list the "(.*)" assets sorted by "(.*)"$/, async (type: string, sort: string) => {
    page = await list(type, { sort: sort as 'text' | 'updatedAt' });
  });
  when(/^I list the "(.*)" assets matching "(.*)"$/, async (type: string, q: string) => {
    page = await list(type, { q });
  });
  when(/^I list the "(.*)" assets with the tag "(.*)"$/, async (type: string, tag: string) => {
    page = await list(type, { tag });
  });
  when(/^I list the "(.*)" assets with limit (\d+) and offset (\d+)$/, async (type: string, limit: string, offset: string) => {
    page = await list(type, { limit: Number(limit), offset: Number(offset) });
  });
  when(/^I try to list the "(.*)" assets$/, async (type: string) => {
    thrown = await captureError(() => list(type));
  });
  then('every source should have been listed exactly once', () => {
    expect(listCalls).toBe(1);
  });

  when('I read the summary', async () => {
    listCalls = 0;
    summary = await service.summary('en');
  });

  when(/^I open the "(.*)" library$/, async (language: string) => {
    listCalls = 0;
    openedListReads = 0;
    opened = await service.open(language);
    openedCalls = listCalls;
  });

  const queryOf = (type: string, tag?: string, limit = 50, offset = 0): Parameters<LibraryReadService['list']>[0] => ({
    language: 'en',
    type: type as AssetType,
    sort: 'text',
    limit,
    offset,
    ...(tag === undefined ? {} : { tag }),
  });

  /** An opened library's list, adding up what it reads on the way. */
  const openedList = async (query: Parameters<LibraryReadService['items']>[0]): Promise<LibraryItemsPage> => {
    const before = reads;
    const result = await opened.list(query);
    openedListReads += reads - before;
    return result;
  };

  then(/^its list of "(.*)" assets with the tag "(.*)" should equal the plain list$/, async (type: string, tag: string) => {
    expect(await openedList(queryOf(type, tag))).toEqual(await service.items(queryOf(type, tag)));
  });
  then(/^its list of "(.*)" assets should equal the plain list$/, async (type: string) => {
    expect(await openedList(queryOf(type))).toEqual(await service.items(queryOf(type)));
  });
  then(/^its list of "(.*)" assets with limit (\d+) and offset (\d+) should equal the plain list$/, async (type: string, limit: string, offset: string) => {
    const query = queryOf(type, undefined, Number(limit), Number(offset));
    expect(await openedList(query)).toEqual(await service.items(query));
  });
  when(/^I read the "(.*)" items for a check$/, async (type: string) => {
    await service.items(queryOf(type));
  });
  then(/^its list of "(.*)" assets should equal the plain list without the reviews$/, async (type: string) => {
    const plain = await service.list(queryOf(type));
    expect(await openedList(queryOf(type))).toEqual({ ...plain, items: plain.items.map(({ review: _review, ...item }) => item) });
  });
  when(/^I read the detail of "(.*)"$/, async (id: string) => {
    await service.detail(id);
  });
  then(/^the reviews read should be those of "(.*)" only$/, (id: string) => {
    expect(reviewsOf).toEqual([id]);
    expect(reviewReads).toBe(0);
  });
  then('the reviews should have been read once, by the plain list', () => {
    expect(reviewReads).toBe(1);
  });
  then(/^the pages of its words of one item each should be "(.*)", worked out once$/, async (ids: string) => {
    const whole = await openedList(queryOf('word'));
    const pages = await Promise.all(whole.items.map((_, offset) => openedList(queryOf('word', undefined, 1, offset))));
    expect(pages.flatMap((one) => one.items).map((item) => item.id)).toEqual(ids.split(', '));
    // The very objects of the first answer: nothing was filtered, built or sorted again.
    pages.forEach((one, offset) => {
      expect(one.items[0]).toBe(whole.items[offset]);
    });
  });
  then(/^its words with the tag "(.*)" should be "(.*)", with (\d+) match$/, async (tag: string, ids: string, total: string) => {
    const found = await openedList(queryOf('word', tag));
    expect(found.items.map((item) => item.id).join(', ')).toBe(ids);
    expect(found.total).toBe(Number(total));
  });
  then('every source should have been listed exactly once by the opened library, and its lists should have read nothing more', () => {
    // The open read each source once. Its lists then read no source, registry row or app index again (the plain lists
    // they were compared with did).
    expect(openedCalls).toBe(1);
    expect(openedListReads).toBe(0);
  });
  then(/^its sizes should cover "(.*)"$/, (keys: string) => {
    expect([...opened.files().keys()].sort()).toEqual(keys.split(', ').sort());
  });
  then(/^its word segments should cover "(.*)"$/, (ids: string) => {
    expect([...opened.wordSegments().keys()].sort()).toEqual(ids.split(', ').sort());
  });

  then(/^the texts should be "(.*)"$/, (texts: string) => {
    expect(page.items.map((item) => item.text).join(', ')).toBe(texts);
  });
  then(/^the total should be (\d+)$/, (total: string) => {
    expect(page.total).toBe(Number(total));
  });
  then(/^the count of "(.*)" should be (\d+) with (\d+) missing audio$/, (type: string, total: string, missing: string) => {
    expect(summary.counts[type as AssetType]).toEqual({ total: Number(total), missingAudio: Number(missing) });
  });
  then(/^the read should fail mentioning "(.*)"$/, (text: string) => {
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain(text);
  });
  then(/^the key of "(.*)" should be "(.*)"$/, (id: string, key: string) => {
    expect(page.items.find((item) => item.id === id)?.key).toBe(key);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.service.feature'))], [steps]);
