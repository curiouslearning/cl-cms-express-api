import type { StepDefinitions } from 'jest-cucumber';
import type { ContentItemFilter, ContentItemRecord, ContentItemsRepository } from '../content-items.repository';
import type { ContentKind, ContentStatus } from '../content-items.types';

export type ContentItemsRepositoryFactory = () => Promise<ContentItemsRepository>;
/** Makes a manifest pin the item, where the repository's pin check sees it (#121 review). */
export type PinItem = (itemId: string) => Promise<void>;

const FIXTURE_PREFIX = 'c0000000-0000-4000-8000-0000000000';
/** "07" ⇄ the fixture id ending in 07; other ids are used as they are. */
const toId = (label: string): string => (/^\d\d$/.test(label) ? `${FIXTURE_PREFIX}${label}` : label);
const toLabel = (id: string): string => (id.startsWith(FIXTURE_PREFIX) ? id.slice(FIXTURE_PREFIX.length) : id);
const labels = (rows: ContentItemRecord[]): string => rows.map((row) => toLabel(row.id)).join(', ');

const item = (id: string, createdAt: string, overrides: Partial<ContentItemRecord> = {}): ContentItemRecord => ({
  id,
  kind: 'lang',
  engineSlug: 'ftm',
  bookSlug: '',
  langCode: 'en',
  version: 9,
  status: 'development',
  filename: `${id}.zip`,
  size: 1234,
  storageKey: `zips/${id}.zip`,
  iconStorageKey: `icons/${id}.png`,
  versionNotes: 'notes',
  uploadedBy: 'editor@curiouslearning.org',
  promotedBy: null,
  promotedAt: null,
  demotedBy: null,
  demotedAt: null,
  lastPromotedBy: null,
  lastPromotedAt: null,
  createdAt: new Date(createdAt),
  packBytes: null,
  packFileCount: null,
  iconBytes: null,
  iconSha256: null,
  sha256: null,
  uploadedRole: null,
  ...overrides,
});

/** "kind "lang" and status "production"" → a filter. */
const parseFilter = (text: string): ContentItemFilter => {
  const filter: ContentItemFilter = {};
  for (const [, field, value] of text.matchAll(/(kind|status|engine|language) "([^"]*)"/g)) {
    if (field === 'kind') filter.kind = value as ContentKind;
    if (field === 'status') filter.status = value as ContentStatus;
    if (field === 'engine') filter.engineSlug = value;
    if (field === 'language') filter.langCode = value;
  }
  return filter;
};

const key = (kind: string, engineSlug: string, bookSlug: string, langCode: string) => ({
  kind: kind as ContentKind,
  engineSlug,
  bookSlug,
  langCode,
});

/** The contract every ContentItemsRepository implementation must pass (content-items.repository.feature). */
export const contentItemsRepositoryContract =
  (factory: ContentItemsRepositoryFactory, pin: PinItem): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: ContentItemsRepository;
    let result: unknown;
    let inserted = new Map<string, ContentItemRecord>();
    let versions: number[] = [];

    given('a content items repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      inserted = new Map();
      versions = [];
    });

    then(/^the items should be "(.*)"$/, async (expected: string) => {
      expect(labels(await repo.findAll())).toBe(expected);
    });

    then(/^the items filtered by (.*) should be "(.*)"$/, async (filter: string, expected: string) => {
      expect(labels(await repo.findAll(parseFilter(filter)))).toBe(expected);
    });

    when(/^I insert the item "(.*)" created at "(.*)"$/, async (id: string, at: string) => {
      const row = item(id, at, { versionNotes: `insert ${String(inserted.size)}` });
      inserted.set(id, row);
      expect(await repo.insert(row)).toEqual(row);
    });

    when(
      /^I insert the item "(.*)" created at "(.*)" with icon SHA-256 "(.*)", pack bytes (\d+), (\d+) files and icon bytes (\d+)$/,
      async (id: string, at: string, iconSha256: string, packBytes: string, files: string, iconBytes: string) => {
        const row = item(id, at, {
          packBytes: Number(packBytes),
          packFileCount: Number(files),
          iconBytes: Number(iconBytes),
          iconSha256,
          sha256: 'b'.repeat(64),
          uploadedRole: 'contributor',
        });
        inserted.set(id, row);
        expect(await repo.insert(row)).toEqual(row);
      },
    );

    when(/^I insert the item "(.*)" created at "(.*)" without pack statistics$/, async (id: string, at: string) => {
      const row = item(id, at);
      inserted.set(id, row);
      expect(await repo.insert(row)).toEqual(row);
    });

    then(/^the items "(.*)" and "(.*)" should read back exactly as inserted$/, async (first: string, second: string) => {
      expect(await repo.findById(first)).toEqual(inserted.get(first));
      expect(await repo.findById(second)).toEqual(inserted.get(second));
    });

    then(/^the first items should be "(.*)"$/, async (expected: string) => {
      const ids = expected.split(', ');
      expect(labels((await repo.findAll()).slice(0, ids.length))).toBe(expected);
    });

    and(/^the item "(.*)" should be exactly what was inserted$/, async (id: string) => {
      expect(await repo.findById(id)).toEqual(inserted.get(id));
    });

    then(
      /^the item "(.*)" should be version (\d+) of "(.*)" in "(.*)"$/,
      async (label: string, version: string, engineSlug: string, status: string) => {
        expect(await repo.findById(toId(label))).toMatchObject({ version: Number(version), engineSlug, status });
      },
    );

    and(/^the item "(.*)" should not exist$/, async (label: string) => {
      expect(await repo.findById(toId(label))).toBeUndefined();
    });

    when(/^I promote the item "(.*)" at "(.*)"$/, async (label: string, at: string) => {
      result = await repo.update(toId(label), {
        status: 'production',
        promotedBy: 'admin@curiouslearning.org',
        promotedAt: new Date(at),
        lastPromotedBy: 'admin@curiouslearning.org',
        lastPromotedAt: new Date(at),
      });
    });

    when(/^I update the item "(.*)" with nothing$/, async (label: string) => {
      result = await repo.update(toId(label), {});
    });

    then(/^the update should return the item "(.*)" promoted at "(.*)"$/, async (label: string, at: string) => {
      const row = result as ContentItemRecord | undefined;
      expect(row?.status).toBe('production');
      expect(row?.promotedAt?.toISOString()).toBe(at);
      expect(row?.lastPromotedAt?.toISOString()).toBe(at);
      expect(row).toEqual(await repo.findById(toId(label)));
    });

    let remembered: ContentItemRecord | undefined;
    const packValues = { packBytes: 0, packFileCount: 0, iconBytes: 0, iconSha256: '' };

    given(/^I remember the item "(.*)"$/, async (label: string) => {
      remembered = await repo.findById(toId(label));
      expect(remembered?.packBytes).toBeNull();
    });

    when(
      /^I record pack bytes (\d+), (\d+) files, icon bytes (\d+) and icon SHA-256 "(.*)" on the item "(.*)"$/,
      async (bytes: string, files: string, iconBytes: string, sha256: string, label: string) => {
        Object.assign(packValues, { packBytes: Number(bytes), packFileCount: Number(files), iconBytes: Number(iconBytes), iconSha256: sha256 });
        result = await repo.update(toId(label), packValues);
      },
    );

    then(/^the update should return the item "(.*)" with those pack values and every other value as remembered$/, (label: string) => {
      expect((result as ContentItemRecord | undefined)?.id).toBe(toId(label));
      expect(result).toEqual({ ...remembered, ...packValues });
    });

    and(/^reading the item "(.*)" should give the same$/, async (label: string) => {
      expect(await repo.findById(toId(label))).toEqual(result);
    });

    then('the update should return nothing', () => {
      expect(result).toBeUndefined();
    });

    when(/^I delete the items "(.*)"$/, async (list: string) => {
      result = await repo.deleteByIds(list === '' ? [] : list.split(', ').map(toId));
    });

    then(/^(\d+) items should have been deleted$/, (count: string) => {
      expect(result).toBe(Number(count));
    });

    given(/^the item "(.*)" is pinned by a manifest$/, async (label: string) => {
      await pin(toId(label));
    });

    when(/^I delete the items "(.*)" unless pinned$/, async (list: string) => {
      result = await repo.deleteUnpinned(list === '' ? [] : list.split(', ').map(toId));
    });

    then(/^the items "(.*)" should have been deleted and "(.*)" kept as pinned$/, (deleted: string, pinned: string) => {
      const ids = (text: string): string[] => (text === '' ? [] : text.split(', ').map(toId));
      expect(result).toEqual({ deleted: ids(deleted), pinned: ids(pinned) });
    });

    then(
      /^the next version of "(.*)" "(.*)" "(.*)" "(.*)" should be (\d+)$/,
      async (kind: string, engineSlug: string, bookSlug: string, langCode: string, version: string) => {
        expect(await repo.nextVersion(key(kind, engineSlug, bookSlug, langCode))).toBe(Number(version));
      },
    );

    when(
      /^I insert version (\d+) of "(.*)" "(.*)" "(.*)" "(.*)"$/,
      async (version: string, kind: string, engineSlug: string, bookSlug: string, langCode: string) => {
        await repo.insert(
          item('v-insert', '2026-10-13T00:00:00.000Z', {
            ...key(kind, engineSlug, bookSlug, langCode),
            version: Number(version),
          }),
        );
      },
    );

    when(
      /^three uploads of "(.*)" "(.*)" "(.*)" "(.*)" ask for a version at the same time$/,
      async (kind: string, engineSlug: string, bookSlug: string, langCode: string) => {
        const wanted = key(kind, engineSlug, bookSlug, langCode);
        versions = await Promise.all([repo.nextVersion(wanted), repo.nextVersion(wanted), repo.nextVersion(wanted)]);
      },
    );

    then('they should get the versions 1, 2 and 3', () => {
      expect([...versions].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    });
  };
