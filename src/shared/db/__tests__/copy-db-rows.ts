import { assertContentKey } from '@/features/v2-format';
import type { Database } from '@/shared/db/client';
import * as schema from '@/shared/db/schema';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';

/**
 * One coherent source for the Postgres copy scenarios (Git Issue #105, finding (e)): rows in every moved
 * table, inserted through the typed Drizzle tables (so the compiler checks every column), and the files the rows
 * point to. A step asserts every moved table holds rows, so a table added to the copy plan without rows here fails.
 */

export const SOURCE_API_BASE = 'https://test.example.org';
export const TARGET_API_BASE = 'https://prod.example.org';

const at = new Date('2026-12-01T10:00:00.123Z');
const later = new Date('2026-12-02T11:30:00.456Z');
const by = 'editor@example.org';

type AppSchemaVersion = typeof schema.appSchemaVersionsTable.$inferInsert;

export async function insertEveryMovedTable(db: Database): Promise<void> {
  await db.insert(schema.languagesTable).values({
    code: 'fr',
    tagId: 'fr',
    displayName: 'French',
    displayNameNative: 'Français',
    languageInEnglishName: 'French',
    description: '',
    createdAt: at,
  });
  await db.insert(schema.graphemesTable).values({
    id: 'g1',
    languageCode: 'fr',
    text: 'a',
    imageKey: 'graphemes/g1/image.png',
    imageType: 'image/png',
    imageBytes: 6,
    createdAt: at,
    updatedAt: later,
  });
  await db.insert(schema.phonemesTable).values({ id: 'p1', languageCode: 'fr', label: 'a', ipa: 'a', createdAt: at, updatedAt: at });
  await db.insert(schema.graphemeSoundsTable).values({
    id: 's1',
    graphemeId: 'g1',
    phonemeId: 'p1',
    audioKey: 'graphemes/g1/sounds/s1/audio.mp3',
    audioType: 'audio/mpeg',
    audioBytes: 8,
    sortOrder: 0,
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(schema.wordsTable).values({
    id: 'w1',
    languageCode: 'fr',
    text: 'ami',
    gloss: 'friend',
    tags: ['noun', 'é'],
    audioKey: 'words/w1/audio.mp3',
    audioType: 'audio/mpeg',
    audioBytes: 8,
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(schema.wordSegmentsTable).values({ wordId: 'w1', position: 0, soundId: 's1' });
  await db.insert(schema.syllablesTable).values({ id: 'y1', languageCode: 'fr', text: 'ba', createdAt: at, updatedAt: at });
  await db.insert(schema.sentencesTable).values({ id: 'st1', languageCode: 'fr', text: 'bonjour', gloss: 'hello', createdAt: at, updatedAt: at });
  await db.insert(schema.uiTextsTable).values({
    id: 'u1',
    languageCode: 'fr',
    uiKey: 'common.ok',
    text: 'OK',
    position: 1,
    sourceText: 'OK',
    approvedAt: later,
    approvedBy: by,
    createdAt: at,
    updatedAt: later,
  });
  await db.insert(schema.libraryAssetsTable).values({
    id: 'a1',
    languageCode: 'fr',
    assetType: 'word',
    key: 'ami',
    text: 'ami',
    contentFingerprint: 'cf-1',
    createdAt: at,
    updatedAt: at,
  });
  await db.insert(schema.librarySnapshotsTable).values({
    id: 'ls1',
    languageCode: 'fr',
    day: '2026-12-01',
    n: 1,
    digest: 'digest-1',
    assetCount: 1,
    createdAt: at,
    createdBy: by,
  });
  await db.insert(schema.librarySnapshotItemsTable).values({
    snapshotId: 'ls1',
    assetId: 'a1',
    assetType: 'word',
    key: 'ami',
    text: 'ami',
    contentFingerprint: 'cf-1',
  });
  await db.insert(schema.engineSlugsTable).values({ slug: 'ftm', createdBy: by, createdAt: at });
  await db.insert(schema.coreSlugsTable).values({ engineSlug: 'ftm', slug: 'book1', createdBy: by, createdAt: at });
  await db.insert(schema.enginesTable).values({
    slug: 'ftm',
    title: 'Feed The Monster',
    urlTemplate: 'https://example.org/{lang}',
    userType: 'child',
    hasCoreLevel: false,
    orientation: 'landscape',
    createdAt: at,
  });
  await db.insert(schema.coresTable).values({ engineSlug: 'ftm', slug: 'book1', title: 'Book 1', createdAt: at });
  // Two versions of the engine's list, both activated at the same instant: the insertion order (seq) makes revision 2
  // the active one, and the copy must keep that.
  await db.insert(schema.engineRequirementVersionsTable).values([
    { id: 'rv1', engineSlug: 'ftm', revision: 1, note: 'first', rules: [], source: 'admin', createdAt: at, createdBy: by },
    { id: 'rv2', engineSlug: 'ftm', revision: 2, note: 'second', rules: [], source: 'import', createdAt: later, createdBy: by },
  ]);
  await db.insert(schema.requirementActivationsTable).values({
    id: 'ra1',
    engineSlug: 'ftm',
    versionId: 'rv1',
    revision: 1,
    previousRevision: null,
    activatedAt: later,
    activatedBy: by,
  });
  await db.insert(schema.requirementActivationsTable).values({
    id: 'ra2',
    engineSlug: 'ftm',
    versionId: 'rv2',
    revision: 2,
    previousRevision: 1,
    activatedAt: later,
    activatedBy: by,
  });
  await db.insert(schema.contentItemsTable).values([
    {
      id: 'ci-engine',
      kind: 'engine',
      engineSlug: 'ftm',
      bookSlug: '',
      langCode: '',
      version: 1,
      status: 'production',
      filename: 'ftm.zip',
      size: 10,
      storageKey: 'zips/ftm-core-v1-aaaaaaaa.zip',
      versionNotes: '',
      uploadedBy: by,
      createdAt: at,
    },
    {
      id: 'ci-fr',
      kind: 'lang',
      engineSlug: 'ftm',
      bookSlug: '',
      langCode: 'fr',
      version: 1,
      status: 'development',
      filename: 'ftm-fr.zip',
      size: 6,
      storageKey: 'zips/ftm-lang-fr-v1-bbbbbbbb.zip',
      iconStorageKey: 'icons/ftm___fr-v1-bbbbbbbb.png',
      versionNotes: 'first',
      uploadedBy: by,
      createdAt: later,
      packBytes: 8,
      packFileCount: 1,
      iconBytes: 7,
      iconSha256: 'icon-sha',
      sha256: 'zip-sha',
      uploadedRole: 'user',
    },
  ]);
  await db.insert(schema.contentItemVersionsTable).values({ kind: 'lang', engineSlug: 'ftm', bookSlug: '', langCode: 'fr', lastVersion: 1 });
  await db.insert(schema.appsTable).values({
    id: 'app1',
    name: 'FTM',
    url: 'https://example.org/schema.json',
    schema: { type: 'object' },
    schemaVersion: '1.0.0',
    activeSchemaId: 'sv1',
    engineSlug: 'ftm',
    createdAt: at,
    updatedAt: at,
    createdBy: by,
  });
  await db.insert(schema.appSchemaVersionsTable).values({
    id: 'sv1',
    appId: 'app1',
    revision: 1,
    schemaVersion: '1.0.0',
    definition: { root: { kind: 'object', fields: [] } } as unknown as AppSchemaVersion['definition'],
    compiled: { type: 'object' },
    publicSchema: { type: 'object' },
    warnings: [],
    versionSuggestion: { kind: 'initial' } as unknown as AppSchemaVersion['versionSuggestion'],
    source: 'editor',
    createdAt: at,
    createdBy: by,
  });
  await db.insert(schema.appSchemaActivationsTable).values({ id: 'sa1', appId: 'app1', schemaId: 'sv1', revision: 1, activatedAt: at, activatedBy: by });
  await db.insert(schema.appContentsTable).values({
    id: 'ac1',
    appId: 'app1',
    name: 'levels',
    langCode: 'fr',
    schemaVersion: '1.0.0',
    data: { levels: [1, 2], word: { type: 'word', id: 'w1' } },
    createdAt: at,
    updatedAt: at,
    createdBy: by,
    updatedBy: by,
  });
  // An older version of the same content and schema, resolved with the source's base: like the API's, it keeps no
  // reference rows (only the newest version does; Git Issue #105, review of #106).
  await db.insert(schema.appContentVersionsTable).values({
    id: 'acv-0',
    contentId: 'ac1',
    appId: 'app1',
    schemaId: 'sv1',
    schemaVersion: '1.0.0',
    data: { levels: [1], word: { type: 'word', id: 'w1' } },
    resolved: { levels: [1], word: { id: 'w1', text: 'ami', audioUrl: `${SOURCE_API_BASE}/api/words/w1/audio` } },
    hasReferences: true,
    source: 'editor',
    createdAt: at,
    createdBy: by,
  });
  await db.insert(schema.appContentVersionsTable).values({
    id: 'acv-1',
    contentId: 'ac1',
    appId: 'app1',
    schemaId: 'sv1',
    schemaVersion: '1.0.0',
    data: { levels: [1, 2], word: { type: 'word', id: 'w1' }, linkUrl: `${SOURCE_API_BASE}/keep` },
    // The word reference resolved with the source's API base; `linkUrl` is authored, outside any reference.
    resolved: { levels: [1, 2], word: { id: 'w1', text: 'ami', audioUrl: `${SOURCE_API_BASE}/api/words/w1/audio` }, linkUrl: `${SOURCE_API_BASE}/keep` },
    hasReferences: true,
    source: 'editor',
    createdAt: at,
    createdBy: by,
  });
  await db.insert(schema.appContentReferencesTable).values({
    contentVersionId: 'acv-1',
    contentId: 'ac1',
    schemaId: 'sv1',
    path: '/word',
    refType: 'word',
    targetId: 'w1',
    fingerprint: 'fp-1',
  });
  await db.insert(schema.languageAppOverridesTable).values({ langCode: 'fr', appKey: 'ftm', state: 'off', title: 'Le monstre', sortOrder: 1, updatedBy: by, updatedAt: at });
  // #121 T027: French's language manifest, edited once, pinning the two content items above.
  await db.insert(schema.gameManifestsTable).values({
    id: 'gm-fr',
    purpose: 'language',
    langCode: 'fr',
    name: 'French',
    description: 'é',
    version: 2,
    createdAt: at,
    createdBy: 'system',
    updatedAt: later,
    updatedBy: by,
  });
  await db.insert(schema.gameManifestEntriesTable).values({
    manifestId: 'gm-fr',
    appKey: 'ftm',
    engineSlug: 'ftm',
    bookSlug: '',
    position: 1,
    engineItemId: 'ci-engine',
    coreItemId: null,
    langItemId: 'ci-fr',
    title: 'Le monstre',
    enabled: false,
    updatedAt: later,
    updatedBy: by,
  });
  // Git Issue #65: a closed group that gets a manifest for French.
  await db.insert(schema.groupsTable).values({
    id: 'gr1',
    code: 'pilot-north',
    name: 'Pilot schools, north',
    status: 'closed',
    version: 3,
    createdAt: at,
    createdBy: by,
    updatedAt: later,
    updatedBy: by,
  });
  await db.insert(schema.groupManifestsTable).values({ groupId: 'gr1', langCode: 'fr', manifestId: 'gm-fr', givenAt: later, givenBy: by });
  // Git Issue #39: a word's recording and the one it replaced, and what the grapheme's audio fingerprint was made of.
  await db.insert(schema.libraryAudioVersionsTable).values(
    [1, 2].map((version) => ({
      id: `av-${String(version)}`,
      assetId: 'w1',
      assetType: 'word',
      slot: 'w1:audio',
      languageCode: 'fr',
      version,
      objectKey: version === 1 ? 'words/w1/audio/av-1.mp3' : 'words/w1/audio.mp3',
      contentType: 'audio/mpeg',
      fingerprint: `fp-av-${String(version)}`,
      bytes: 8,
      note: 'première prise',
      uploadedAt: at,
      uploadedBy: by,
      createdAt: at,
    })),
  );
  await db.insert(schema.libraryGraphemeAudioTable).values({ fingerprint: 'fp-g1', graphemeId: 'g1', languageCode: 'fr', sounds: [{ soundId: 's1', fingerprint: 'fp-s1' }] });
  // Git Issue #40: the word's review, then its recording's.
  await db.insert(schema.libraryReviewsTable).values([
    { id: 'rv-1', assetId: 'w1', languageCode: 'fr', state: 'problemFound' as const, comment: 'mal orthographié', contentFingerprint: 'fp-w1', via: 'session' as const, createdAt: at, createdBy: by },
    { id: 'rv-2', assetId: 'w1', languageCode: 'fr', audioVersionId: 'av-2', state: 'aiChecked' as const, via: 'bearer' as const, createdAt: later, createdBy: by },
  ]);
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The uploads store holding every file the rows point to. */
export const sourceUploadsForRows = (): ObjectStore =>
  createMemoryObjectStore({
    'graphemes/g1/image.png': { bytes: bytes('png-g1'), contentType: 'image/png' },
    'graphemes/g1/sounds/s1/audio.mp3': { bytes: bytes('mp3-s1'), contentType: 'audio/mpeg' },
    'words/w1/audio/av-1.mp3': { bytes: bytes('mp3-old1'), contentType: 'audio/mpeg' },
    'words/w1/audio.mp3': { bytes: bytes('mp3-w1'), contentType: 'audio/mpeg' },
    'zips/ftm-core-v1-aaaaaaaa.zip': { bytes: bytes('zip-engine'), contentType: 'application/zip' },
    'zips/ftm-lang-fr-v1-bbbbbbbb.zip': { bytes: bytes('zip-fr'), contentType: 'application/zip' },
    'icons/ftm___fr-v1-bbbbbbbb.png': { bytes: bytes('icon-fr'), contentType: 'image/png' },
  });

/** The public content store holding the extracted pack and icon of `ci-fr`. */
export const sourceContentForRows = (): ObjectStore =>
  createMemoryObjectStore(
    {
      'static/packs/ci-fr/manifest.json': { bytes: bytes('{"fr":1}'), contentType: 'application/json' },
      'static/icons/ci-fr.png': { bytes: bytes('icon-fr'), contentType: 'image/png' },
    },
    { assertKey: assertContentKey },
  );
