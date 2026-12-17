import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey, iconPath, packManifestPath } from '@/features/v2-format';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import { CONTENT_ITEM_IDS, contentItemsFixtures } from '../content-items.fixtures';
import type { PendingPackDeletionsRepository } from '../content-items.pending.repository';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import type { ContentItemRecord, ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService, type ContentItemsService } from '../content-items.service';
import type { ContentStatus, SupersededReport } from '../content-items.types';

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));
const publicKeys = (id: string): string[] => [packManifestPath(id), `static/packs/${id}/files/a.png`, iconPath(id)];

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: ContentItemsRepository;
  let pending: PendingPackDeletionsRepository;
  let store: ObjectStore;
  let failing: Set<string>;
  let recent: Set<string>;
  let publishRunning = false;
  let ids: string[];
  let preview: SupersededReport | undefined;
  let removed: SupersededReport | undefined;
  let pinnedAfterScan = new Set<string>();

  const service = (): ContentItemsService =>
    createContentItemsService({
      repository,
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent, publishRunning }),
      pendingDeletions: pending,
      contentObjects: store,
      now: () => new Date('2026-11-25T12:00:00.000Z'),
    });

  const putPublicFiles = async (id: string): Promise<void> => {
    for (const key of publicKeys(id)) await store.putBytes(key, Buffer.from('x'), 'application/octet-stream');
  };

  const seed = (rows: ContentItemRecord[]): void => {
    ids = rows.map((row) => row.id);
    pinnedAfterScan = new Set();
    // The service's own pin check (its pinnedBy port) is left out, so it sees no pin; only the repository's does.
    repository = createMockContentItemsRepository(rows, { pinned: (wanted) => Promise.resolve(new Set(wanted.filter((id) => pinnedAfterScan.has(id)))) });
    pending = createMockPendingPackDeletionsRepository();
    failing = new Set();
    recent = new Set();
    publishRunning = false;
    const inner = createMemoryObjectStore({}, { assertKey: assertContentKey });
    store = {
      ...inner,
      delete: async (key) => {
        if (failing.has(key)) throw new Error('permission denied');
        await inner.delete(key);
      },
    };
  };

  const record = (row: Record<string, string>, i: number, slot: Pick<ContentItemRecord, 'kind' | 'engineSlug' | 'bookSlug' | 'langCode'>): ContentItemRecord => {
    const base = contentItemsFixtures().find((candidate) => candidate.id === CONTENT_ITEM_IDS.ftmFrV1);
    if (!base) throw new Error('No French fixture');
    return {
      ...base,
      ...slot,
      id: row['id'] ?? '',
      version: Number(row['version']),
      status: (row['status'] || 'development') as ContentStatus,
      storageKey: `zips/${row['id'] ?? ''}.zip`,
      iconStorageKey: null,
      createdAt: new Date(Date.UTC(2026, 10, 1 + i)),
    };
  };

  given(/^the "(.*)" "(.*)" language pack versions:$/, (engine: string, lang: string, table: Record<string, string>[]) => {
    seed(table.map((row, i) => record(row, i, { kind: 'lang', engineSlug: engine, bookSlug: '', langCode: lang })));
  });

  given('the pack versions:', (table: Record<string, string>[]) => {
    seed(
      table.map((row, i) =>
        record(row, i, {
          kind: row['kind'] as ContentItemRecord['kind'],
          engineSlug: row['engine'] ?? '',
          bookSlug: row['book'] ?? '',
          langCode: row['lang'] ?? '',
        }),
      ),
    );
  });

  given('a publish is running', () => {
    publishRunning = true;
  });

  given('every version has public files', async () => {
    for (const id of ids) await putPublicFiles(id);
  });

  given(/^the recent revisions use "(.*)"$/, (used: string) => {
    recent = new Set(list(used));
  });

  given(/^the deleted versions "(.*)" are pending with public files$/, async (deleted: string) => {
    for (const id of list(deleted)) {
      await pending.add({ itemId: id, deletedBy: 'admin@curiouslearning.org', deletedAt: new Date('2026-11-20T10:00:00.000Z') });
      await putPublicFiles(id);
    }
  });

  given(/^the content store fails to delete the icon of "(.*)"$/, (id: string) => {
    failing.add(iconPath(id));
  });

  when(/^the clean-up runs(?: as "(.*)")?$/, async (by: string | undefined) => {
    removed = await service().removeSuperseded(by ?? 'admin@curiouslearning.org');
  });

  given(/^a manifest pins "(.*)" just after the clean-up's scan$/, (id: string) => {
    pinnedAfterScan.add(id);
  });

  then(/^the clean-up should report "(.*)" removed, (\d+) bytes freed$/, (named: string, bytes: string) => {
    expect(removed?.items.map((item) => item.id)).toEqual(list(named));
    expect(removed?.freedBytes).toBe(Number(bytes));
  });

  when('the clean-up is previewed', async () => {
    preview = await service().findSuperseded();
  });

  then(/^the preview should name "(.*)"$/, (named: string) => {
    expect(preview?.items.map((item) => item.id)).toEqual(list(named));
  });

  then(/^the versions left should be "(.*)"$/, async (left: string) => {
    expect((await repository.findAll()).map((row) => row.id).sort()).toEqual(list(left));
  });

  then(/^the public files of "(.*)" should (be gone|still be there)$/, async (which: string, how: string) => {
    for (const id of list(which)) {
      for (const key of publicKeys(id)) expect(await store.exists(key)).toBe(how === 'still be there');
    }
  });

  then('nothing should be pending', async () => {
    expect(await pending.findAll()).toEqual([]);
  });

  then(/^the pending deletions should be "(.*)"$/, async (expected: string) => {
    expect((await pending.findAll()).map((row) => row.itemId)).toEqual(list(expected));
  });

  then(/^"(.*)" should be pending as deleted by "(.*)"$/, async (id: string, by: string) => {
    expect((await pending.findAll()).find((row) => row.itemId === id)?.deletedBy).toBe(by);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.cleanup.service.feature'))], [steps]);
