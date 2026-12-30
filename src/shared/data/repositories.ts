// The single swap point between mock data and real data access. Aggregates every feature's repository
// port; contains no business logic.
import {
  countAppContentRows,
  countReferencesIn,
  createMockAppsRepository,
  createMockSchemaProposalsRepository,
  createPostgresAppsRepository,
  createPostgresSchemaProposalsRepository,
  type AppsRepository,
  type SchemaProposalsRepository,
} from '@/features/apps';
import { createMockAuditLogRepository, createPostgresAuditLogRepository, type AuditLogRepository } from '@/features/audit-log';
import {
  contentItemBlobs,
  createMockContentItemsRepository,
  createMockPendingPackDeletionsRepository,
  createMockUploadClaimsRepository,
  createPostgresContentItemsRepository,
  createPostgresPendingPackDeletionsRepository,
  createPostgresUploadClaimsRepository,
  lockContentItemsIn,
  type ContentItemsRepository,
  type PendingPackDeletionsRepository,
  type UploadClaimsRepository,
} from '@/features/content-items';
import { createMockEnginesRepository, createPostgresEnginesRepository, type EnginesRepository } from '@/features/engines';
import {
  createMockGameManifestsRepository,
  createPostgresGameManifestsRepository,
  deleteGameManifestsOfLanguage,
  lockGameManifestIn,
  pinnedItemIds,
  pinnedItemIdsIn,
  type GameManifestsRepository,
} from '@/features/game-manifests';
import {
  createMockLanguageAppOverridesRepository,
  createPostgresLanguageAppOverridesRepository,
  deleteLanguageAppOverrides,
  type LanguageAppOverridesRepository,
} from '@/features/language-apps';
import {
  createMockLanguagesRepository,
  createPostgresLanguagesRepository,
  lockLanguageForShare,
  type LanguagesRepository,
} from '@/features/languages';
import {
  createMockRegistry,
  createPostgresLibraryRepository,
  countLibraryRows,
  createPostgresRegistryWriter,
  lockLibraryReferenceTargets,
  mockLibraryReferenceLocker,
  createMockAudioVersionsRepository,
  createPostgresAudioVersionsRepository,
  createMockMediaDraftsRepository,
  createPostgresMediaDraftsRepository,
  createMockReviewsRepository,
  createPostgresReviewsRepository,
  deleteReviewsOfLanguage,
  type AudioVersionsRepository,
  type LibraryRepository,
  type MediaDraftsRepository,
  type ReviewsRepository,
} from '@/features/library';
import {
  createMockManifestsRepository,
  createPostgresManifestsRepository,
  type ManifestsRepository,
} from '@/features/manifests';
import {
  createMockMcpTokensRepository,
  createPostgresMcpTokensRepository,
  type McpTokensRepository,
} from '@/features/mcp-tokens';
import { createMockMcpOAuthRepository, createPostgresMcpOAuthRepository, type McpOAuthRepository } from '@/features/mcp-oauth';
import {
  countPhonicsRows,
  createMockPhonicsRepository,
  createPostgresPhonicsRepository,
  lockReferenceTargets,
  mockReferenceLocker,
  type PhonicsRepository,
  type ReferenceTargetKey,
} from '@/features/phonics';
import {
  createMockPreviewsRepository,
  createPostgresPreviewsRepository,
  type PreviewsRepository,
} from '@/features/previews';
import {
  createMockRequirementsRepository,
  createPostgresRequirementsRepository,
  type RequirementsRepository,
} from '@/features/requirements';
import {
  createMockPublishingRepository,
  createPostgresPublishingRepository,
  type PublishingRepository,
} from '@/features/publishing';
import {
  createMockSessionsRepository,
  createPostgresSessionsRepository,
  type SessionsRepository,
} from '@/features/session';
import { createMockUsersRepository, createPostgresUsersRepository, removeReviewLanguage, type UsersRepository } from '@/features/users';
import {
  createMockRevisionsRepository,
  createPostgresRevisionsRepository,
  type RevisionsRepository,
} from '@/features/revisions';
import { createMockReviewAssignmentsRepository, createPostgresReviewAssignmentsRepository, deleteReviewAssignmentsOfLanguage, type ReviewAssignmentsRepository } from '@/features/review-assignments';
import { createMockGroupsRepository, createPostgresGroupsRepository, deleteGroupManifestsOfLanguage, groupsListingIn, type GroupsRepository } from '@/features/groups';
import { assertContentKey } from '@/features/v2-format';
import type { Database } from '@/shared/db/client';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { createKeyedLock } from './keyed-lock';
import type { AssetRegistryWriter } from './asset-registry';
import { createMockUnitOfWork, createPostgresUnitOfWork, type UnitHandle, type UnitOfWork } from './unit-of-work';

/** The reference kinds phonics owns (the apps feature types them as plain strings; the library owns syllables and sentences). */
const isPhonicsKind = (target: { type: string; id: string }): target is ReferenceTargetKey =>
  target.type === 'grapheme' || target.type === 'word' || target.type === 'sound';

/** The keys found by both owners' locks (phonics first, then the library: always the same order). */
const union = (a: Set<string>, b: Set<string>): Set<string> => new Set([...a, ...b]);

export interface Repositories {
  engines: EnginesRepository;
  languages: LanguagesRepository;
  /** Per-language overrides of the automatic app list (spec 029); edited through /api/languages/:code/apps (spec 035). */
  languageAppOverrides: LanguageAppOverridesRepository;
  contentItems: ContentItemsRepository;
  /** Manifests: each language's list of games with a pinned version of each part (#121). */
  gameManifests: GameManifestsRepository;
  /** Groups and the manifest each gets per language (Git Issue #65). */
  groups: GroupsRepository;
  uploadClaims: UploadClaimsRepository;
  /** Deleted versions whose public files are not all deleted yet (spec 035). */
  pendingPackDeletions: PendingPackDeletionsRepository;
  /** Each schema app's proposal: the schema its engine's newest upload carried (Git Issue #119). */
  schemaProposals: SchemaProposalsRepository;
  manifests: ManifestsRepository;
  users: UsersRepository;
  mcpTokens: McpTokensRepository;
  /** The Claude connector's OAuth clients, codes and grants (spec 025). */
  mcpOAuth: McpOAuthRepository;
  publishing: PublishingRepository;
  sessions: SessionsRepository;
  previews: PreviewsRepository;
  /** Graphemes, phonemes, sounds and words (spec 009). */
  phonics: PhonicsRepository;
  /** Apps and their contents (spec 010). */
  apps: AppsRepository;
  /** The library's asset registry, read side (spec 019). */
  library: LibraryRepository;
  /** Pictures and recordings a token wrote, waiting for a signed-in editor (Git Issue #83). */
  mediaDrafts: MediaDraftsRepository;
  /** Every recording that was served, numbered (Git Issue #39). */
  audioVersions: AudioVersionsRepository;
  /** The review history of assets and recordings (Git Issue #40); append-only. */
  reviews: ReviewsRepository;
  /** Who reviews which assets by when, and their checks (Git Issue #62). */
  reviewAssignments: ReviewAssignmentsRepository;
  /** Saved game asset requirement lists (CLT-129 POC). */
  requirements: RequirementsRepository;
  /** v2 publish attempts (spec 032): the publish lock and the live revision. */
  revisions: RevisionsRepository;
  /** The audit log of Publish, rollback, promote and demote (Git Issue #63); append-only. */
  auditLog: AuditLogRepository;
  /** The registry writer of the library's own table, for the one workflow that writes registry entries in a unit (spec 021 R18). */
  registryWriter: AssetRegistryWriter<UnitHandle>;
  /** All-or-nothing units over several repositories (spec 021): the transaction a bulk write owns. */
  unitOfWork: UnitOfWork;
  /** Blob storage (ZIPs, icons). Not a repository, but swapped the same way. */
  objects: ObjectStore;
  /**
   * Public content (spec 027): v2 files, packs and icons the app reads without credentials. Separate from `objects`
   * (raw uploads stay private); empty by default, the configured store in the server.
   */
  contentObjects: ObjectStore;
}

/**
 * Available data sources: `mock` (in-memory, seeded from each feature's fixtures; no database) and `postgres`
 * (every repository on one database client; spec 008). Selected with `DATA_SOURCE`.
 */
export const DATA_SOURCES = ['mock', 'postgres'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/**
 * Fresh, independent in-memory repositories seeded from each feature's fixtures. Languages, phonics and apps share a
 * lock per language, so a language delete and a write that refers to it never interleave (as row locks do on Postgres).
 */
export const createMockRepositories = (): Repositories => {
  const lockLanguage = createKeyedLock();
  // Giving a manifest to a group and deleting it run one after the other (Git Issue #65).
  const lockManifest = createKeyedLock();
  const languageAppOverrides = createMockLanguageAppOverridesRepository();
  const gameManifests = createMockGameManifestsRepository(undefined, {
    // A manifest a group lists is not deleted (Git Issue #65).
    groupsListing: async (manifestId) => (await groups.findAll({ manifestId })).map(({ group: { id, code, name } }) => ({ id, code, name })),
    lock: lockManifest,
  });
  const groups = createMockGroupsRepository(undefined, { manifestExists: async (id) => (await gameManifests.findById(id)) !== undefined, lockManifest });
  const users = createMockUsersRepository(undefined, {
    languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
    lockLanguage,
  });
  const languages = createMockLanguagesRepository(undefined, {
    // Phonics rows, app contents and the library's own rows refer to languages (specs 009, 010 and 019).
    countReferences: async (code) =>
      (await phonics.countByLanguage(code)) + (await apps.countByLanguage(code)) + (await registry.repository.syllables.count(code)) + (await registry.repository.sentences.count(code)) +
      (await registry.repository.uiTexts.count(code)) + (await registry.repository.snapshots.count(code)) +
      // Recordings are never deleted, so neither is a language that has any (Git Issue #39, R-60).
      (await audioVersions.countByLanguage(code)) + (await registry.repository.countSoundAudio(code)),
    // Once nothing refers to the language, its registry rows (all retired) go with it, so a later language of the same
    // code starts with free keys.
    // ... and its app overrides (spec 029: no foreign key; they go with their language), and its manifests (#121),
    // its place in groups (Git Issue #65) and in reviewers' lists (Git Issue #61), and the reviews of its deleted
    // assets (Git Issue #40), and its review assignments (Git Issue #62).
    deleteDependents: async (code) => {
      await registry.atomically((unit) => registry.writer.deleteByLanguage(unit, code));
      await languageAppOverrides.deleteByLanguage(code);
      await gameManifests.deleteByLanguage(code);
      const groupIds = await groups.deleteByLanguage(code);
      const reviewerIds = await users.removeReviewLanguage(code);
      await reviews.deleteByLanguage(code);
      await reviewAssignments.deleteByLanguage(code);
      return { reviewerIds, groupIds };
    },
    lockLanguage,
  });
  const registry = createMockRegistry({
    languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
    lockLanguage,
    countReferences: (targets) => apps.countReferences(targets),
  });
  const audioVersions = createMockAudioVersionsRepository({ languageExists: async (code) => (await languages.findByCode(code)) !== undefined, lockLanguage });
  const reviews = createMockReviewsRepository({
    languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
    assetLive: async (id) => (await registry.repository.findAsset(id))?.retiredAt === null,
    lockLanguage,
  });
  const reviewAssignments = createMockReviewAssignmentsRepository({ languageExists: async (code) => (await languages.findByCode(code)) !== undefined, lockLanguage });
  const phonics = createMockPhonicsRepository(undefined, {
    registry: registry.writer,
    // Deletes count references inside their own unit (spec 019 R6a); apps is built next and only called later.
    countReferences: (targets) => apps.countReferences(targets),
    languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
    lockLanguage,
  });
  const apps = createMockAppsRepository(undefined, {
    lockReferenceTargets: async (targets) =>
      union(await mockReferenceLocker(phonics)(targets.filter(isPhonicsKind)), await mockLibraryReferenceLocker(registry.repository)(targets)),
    languageExists: async (code) => (await languages.findByCode(code)) !== undefined,
    lockLanguage,
  });
  return {
    engines: createMockEnginesRepository(),
    languageAppOverrides,
    languages,
    // A version a manifest pins is never deleted: the delete checks the pins itself (#121 review).
    contentItems: createMockContentItemsRepository(undefined, { pinned: (ids) => pinnedItemIds(gameManifests, ids) }),
    gameManifests,
    groups,
    uploadClaims: createMockUploadClaimsRepository(),
    pendingPackDeletions: createMockPendingPackDeletionsRepository(),
    schemaProposals: createMockSchemaProposalsRepository(),
    manifests: createMockManifestsRepository(),
    users,
    mcpTokens: createMockMcpTokensRepository(),
    mcpOAuth: createMockMcpOAuthRepository(),
    publishing: createMockPublishingRepository(),
    sessions: createMockSessionsRepository(),
    previews: createMockPreviewsRepository(),
    phonics,
    apps,
    library: registry.repository,
    mediaDrafts: createMockMediaDraftsRepository(),
    audioVersions,
    reviews,
    reviewAssignments,
    requirements: createMockRequirementsRepository(),
    revisions: createMockRevisionsRepository(),
    auditLog: createMockAuditLogRepository(),
    unitOfWork: createMockUnitOfWork(lockLanguage),
    registryWriter: registry.writer as unknown as AssetRegistryWriter<UnitHandle>,
    objects: createMemoryObjectStore(contentItemBlobs()),
    contentObjects: createMemoryObjectStore({}, { assertKey: assertContentKey }),
  };
};

/** Every repository on Postgres. Blobs stay in an object store (the server passes the local one). */
export const createPostgresRepositories = (db: Database): Repositories => ({
  engines: createPostgresEnginesRepository(db),
  languageAppOverrides: createPostgresLanguageAppOverridesRepository(db),
  // Language deletes and phonics or app content writes lock the language row, so neither can orphan the other
  // (specs 009 and 010).
  languages: createPostgresLanguagesRepository(db, {
    countReferences: async (tx, code) =>
      (await countPhonicsRows(tx, code)) + (await countAppContentRows(tx, code)) + (await countLibraryRows(tx, code)),
    // The library's registry rows, the language's app overrides (spec 029), its manifests (#121) and its place in
    // groups (#65) and in reviewers' lists (Git Issue #61), the reviews of its deleted assets (Git Issue #40) and its
    // review assignments (Git Issue #62), inside the delete's transaction.
    deleteDependents: async (tx, code) => {
      await createPostgresRegistryWriter().deleteByLanguage(tx, code);
      await deleteLanguageAppOverrides(tx, code);
      await deleteGameManifestsOfLanguage(tx, code);
      const groupIds = await deleteGroupManifestsOfLanguage(tx, code);
      const reviewerIds = await removeReviewLanguage(tx, code);
      await deleteReviewsOfLanguage(tx, code);
      await deleteReviewAssignmentsOfLanguage(tx, code);
      return { reviewerIds, groupIds };
    },
  }),
  // A version a manifest pins is never deleted: the pins are read inside the delete's transaction (#121 review).
  contentItems: createPostgresContentItemsRepository(db, { pinnedIn: pinnedItemIdsIn }),
  // A manifest write locks the versions it newly pins, so it and their delete wait for each other (#121 review); a
  // manifest a group lists is not deleted: its delete reads the groups inside its transaction (#65).
  gameManifests: createPostgresGameManifestsRepository(db, { lockPins: lockContentItemsIn, groupsListing: groupsListingIn }),
  // A group's write locks the manifest it newly lists, so it and the manifest's delete wait for each other (#65).
  groups: createPostgresGroupsRepository(db, { lockManifest: lockGameManifestIn }),
  uploadClaims: createPostgresUploadClaimsRepository(db),
  pendingPackDeletions: createPostgresPendingPackDeletionsRepository(db),
  schemaProposals: createPostgresSchemaProposalsRepository(db),
  manifests: createPostgresManifestsRepository(db),
  // A reviewer's languages are locked as they are given, so none is deleted in between (Git Issue #61).
  users: createPostgresUsersRepository(db, { lockLanguage: lockLanguageForShare }),
  mcpTokens: createPostgresMcpTokensRepository(db),
  mcpOAuth: createPostgresMcpOAuthRepository(db),
  publishing: createPostgresPublishingRepository(db),
  sessions: createPostgresSessionsRepository(db),
  previews: createPostgresPreviewsRepository(db),
  // Deletes count references in their own transaction (spec 019 R6a); content saves lock the referenced rows.
  phonics: createPostgresPhonicsRepository(db, {
    lockLanguage: lockLanguageForShare,
    registry: createPostgresRegistryWriter(),
    countReferences: countReferencesIn,
  }),
  // App content writes lock their language row FOR SHARE, like phonics creates (spec 010).
  apps: createPostgresAppsRepository(db, {
    lockLanguage: lockLanguageForShare,
    lockReferenceTargets: async (tx, targets) =>
      union(await lockReferenceTargets(tx, targets.filter(isPhonicsKind)), await lockLibraryReferenceTargets(tx, targets)),
  }),
  library: createPostgresLibraryRepository(db, {
    registry: createPostgresRegistryWriter(),
    lockLanguage: lockLanguageForShare,
    countReferences: countReferencesIn,
  }),
  mediaDrafts: createPostgresMediaDraftsRepository(db),
  audioVersions: createPostgresAudioVersionsRepository(db, { lockLanguage: lockLanguageForShare }),
  reviews: createPostgresReviewsRepository(db, { lockLanguage: lockLanguageForShare }),
  reviewAssignments: createPostgresReviewAssignmentsRepository(db, { lockLanguage: lockLanguageForShare }),
  requirements: createPostgresRequirementsRepository(db),
  revisions: createPostgresRevisionsRepository(db),
  auditLog: createPostgresAuditLogRepository(db),
  unitOfWork: createPostgresUnitOfWork(db),
  registryWriter: createPostgresRegistryWriter() as unknown as AssetRegistryWriter<UnitHandle>,
  objects: createMemoryObjectStore(contentItemBlobs()),
  contentObjects: createMemoryObjectStore({}, { assertKey: assertContentKey }),
});

export interface RepositoryOptions {
  /** The database client; required for `postgres`. */
  db?: Database | undefined;
  /** Swaps individual repositories (e.g. the object store). */
  overrides?: Partial<Repositories>;
}

/** Builds the repositories for a data source. */
export function createRepositories(source: DataSource, { db, overrides = {} }: RepositoryOptions = {}): Repositories {
  if (source === 'mock') return { ...createMockRepositories(), ...overrides };
  if (!db) throw new Error('DATA_SOURCE=postgres needs a database client (createDatabase in server.ts)');
  return { ...createPostgresRepositories(db), ...overrides };
}
