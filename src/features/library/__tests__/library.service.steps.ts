import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetType } from '@/shared/data/asset-registry';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createLibraryReadService, type LibraryReadService } from '../library.read.service';
import type { LibraryPage } from '../library.types';
import type { AssetSource, SourceItem } from '../library.source';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: LibraryReadService;
  let page: LibraryPage;
  let summary: Awaited<ReturnType<LibraryReadService['summary']>>;
  let thrown: unknown;
  let listCalls = 0;
  let registry: ReturnType<typeof createMockRegistry>;
  const idOf = new Map<string, string>();

  const list = async (type: string, extra: Partial<Parameters<LibraryReadService['list']>[0]> = {}): Promise<LibraryPage> =>
    service.list({ language: 'en', type: type as AssetType, sort: 'text', limit: 50, offset: 0, ...extra });

  given(/^a library with these registered assets in "(.*)":$/, async (language: string, rows: Record<string, string>[]) => {
    registry = createMockRegistry();
    const items: SourceItem[] = [];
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
          targets: [],
        },
        detail: type === 'word' ? { type: 'word', segments: [] } : { type: 'sentence' },
      });
    }
    const source: AssetSource = {
      types: ['word', 'sentence'],
      list: (code) => {
        listCalls += 1;
        return Promise.resolve(items.filter((item) => item.asset.languageCode === code));
      },
      find: (id) => Promise.resolve(items.find((item) => item.asset.id === id)),
    };
    service = createLibraryReadService({
      registry: registry.repository,
      sources: [source],
      references: { usages: () => Promise.resolve([]), targetApps: () => Promise.resolve([]), appExists: () => Promise.resolve(true) },
    });
  });

  given(/^the registry row of "(.*)" is retired$/, async (id: string) => {
    await registry.writer.retire({ undo: [] }, id, new Date());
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
