import type { ContentItemRecord } from './content-items.repository';

type Seed = Pick<ContentItemRecord, 'id' | 'kind' | 'engineSlug' | 'version' | 'status' | 'size'> &
  Partial<ContentItemRecord> & { at: string };

/** Stable ids so clients can deep-link into mock data. */
export const CONTENT_ITEM_IDS = {
  ftmEngineV1: 'c0000000-0000-4000-8000-000000000001',
  ftmEngineV2: 'c0000000-0000-4000-8000-000000000002',
  ftmEnV1: 'c0000000-0000-4000-8000-000000000003',
  ftmEsV1: 'c0000000-0000-4000-8000-000000000004',
  ftmFrV1: 'c0000000-0000-4000-8000-000000000005',
  ftmFrV2: 'c0000000-0000-4000-8000-000000000006',
  crwpEngineV1: 'c0000000-0000-4000-8000-000000000007',
  crwpTheCatV1: 'c0000000-0000-4000-8000-000000000008',
  crwpTheCatEnV1: 'c0000000-0000-4000-8000-000000000009',
  crwpMyFamilyV1: 'c0000000-0000-4000-8000-000000000010',
  crwpMyFamilySwV1: 'c0000000-0000-4000-8000-000000000011',
  ftmEnV2: 'c0000000-0000-4000-8000-000000000012',
  crwpMyFamilySwV2: 'c0000000-0000-4000-8000-000000000013',
} as const;

const item = (seed: Seed): ContentItemRecord => {
  const bookSlug = seed.bookSlug ?? '';
  const langCode = seed.langCode ?? '';
  const token = seed.kind === 'engine' ? 'core' : seed.kind === 'core' ? `book-${bookSlug}` : `lang-${langCode}`;
  const createdAt = new Date(seed.at);
  const promotedAt = seed.status === 'production' ? new Date(createdAt.getTime() + 86_400_000) : null;
  const promotedBy = promotedAt ? 'admin@curiouslearning.org' : null;
  return {
    id: seed.id,
    kind: seed.kind,
    engineSlug: seed.engineSlug,
    bookSlug,
    langCode,
    version: seed.version,
    status: seed.status,
    filename: `${seed.engineSlug}-${token}-v${String(seed.version)}.zip`,
    size: seed.size,
    storageKey: `zips/${seed.engineSlug}-${token}-v${String(seed.version)}-${seed.id.slice(-8)}.zip`,
    iconStorageKey:
      seed.kind === 'lang'
        ? `icons/${seed.engineSlug}__${bookSlug || '_'}__${langCode}-v${String(seed.version)}-${seed.id.slice(-8)}.png`
        : null,
    versionNotes: seed.versionNotes ?? '',
    uploadedBy: seed.uploadedBy ?? 'editor@curiouslearning.org',
    promotedBy,
    promotedAt,
    demotedBy: null,
    demotedAt: null,
    lastPromotedBy: promotedBy,
    lastPromotedAt: promotedAt,
    createdAt,
    // Seeded items were never extracted (spec 028): their packs are not in the content store.
    packBytes: null,
    packFileCount: null,
    iconBytes: null,
    iconSha256: null,
    sha256: null,
    uploadedRole: null,
  };
};

const ids = CONTENT_ITEM_IDS;

/** Mock seed data spanning two-tier (ftm) and three-tier (crwp) engines and both channels. */
export const contentItemsFixtures = (): ContentItemRecord[] => [
  item({ id: ids.ftmEngineV1, kind: 'engine', engineSlug: 'ftm', version: 1, status: 'production', size: 18_400_000, at: '2026-03-04T10:00:00.000Z' }),
  item({ id: ids.ftmEngineV2, kind: 'engine', engineSlug: 'ftm', version: 2, status: 'development', size: 18_950_000, at: '2026-09-25T10:00:00.000Z', versionNotes: 'New level map' }),
  item({ id: ids.ftmEnV1, kind: 'lang', engineSlug: 'ftm', langCode: 'en', version: 1, status: 'production', size: 42_000_000, at: '2026-03-04T11:00:00.000Z' }),
  item({ id: ids.ftmEsV1, kind: 'lang', engineSlug: 'ftm', langCode: 'es', version: 1, status: 'production', size: 39_500_000, at: '2026-03-06T11:00:00.000Z' }),
  item({ id: ids.ftmFrV1, kind: 'lang', engineSlug: 'ftm', langCode: 'fr', version: 1, status: 'development', size: 40_100_000, at: '2026-04-12T11:00:00.000Z', uploadedBy: 'contributor@curiouslearning.org' }),
  item({ id: ids.ftmFrV2, kind: 'lang', engineSlug: 'ftm', langCode: 'fr', version: 2, status: 'development', size: 40_300_000, at: '2026-09-26T11:00:00.000Z', uploadedBy: 'contributor@curiouslearning.org', versionNotes: 'Fixed audio for level 12' }),
  item({ id: ids.crwpEngineV1, kind: 'engine', engineSlug: 'crwp', version: 1, status: 'production', size: 6_200_000, at: '2026-03-02T12:00:00.000Z' }),
  item({ id: ids.crwpTheCatV1, kind: 'core', engineSlug: 'crwp', bookSlug: 'the-cat', version: 1, status: 'production', size: 12_000_000, at: '2026-03-02T13:00:00.000Z' }),
  item({ id: ids.crwpTheCatEnV1, kind: 'lang', engineSlug: 'crwp', bookSlug: 'the-cat', langCode: 'en', version: 1, status: 'production', size: 3_100_000, at: '2026-03-02T14:00:00.000Z' }),
  item({ id: ids.crwpMyFamilyV1, kind: 'core', engineSlug: 'crwp', bookSlug: 'my-family', version: 1, status: 'development', size: 9_800_000, at: '2026-05-10T09:30:00.000Z' }),
  item({ id: ids.crwpMyFamilySwV1, kind: 'lang', engineSlug: 'crwp', bookSlug: 'my-family', langCode: 'sw', version: 1, status: 'development', size: 2_700_000, at: '2026-05-10T10:00:00.000Z' }),
  item({ id: ids.ftmEnV2, kind: 'lang', engineSlug: 'ftm', langCode: 'en', version: 2, status: 'development', size: 42_600_000, at: '2026-09-27T11:00:00.000Z', versionNotes: 'Recorded new narrator' }),
  item({ id: ids.crwpMyFamilySwV2, kind: 'lang', engineSlug: 'crwp', bookSlug: 'my-family', langCode: 'sw', version: 2, status: 'development', size: 2_750_000, at: '2026-09-28T10:00:00.000Z', versionNotes: 'Typo fixes' }),
];
