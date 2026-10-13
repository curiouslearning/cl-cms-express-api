// The single swap point between mock data and real data access. Aggregates every feature's repository
// port; contains no business logic.
import {
  contentItemBlobs,
  createMockContentItemsRepository,
  createMockUploadClaimsRepository,
  createPostgresContentItemsRepository,
  createPostgresUploadClaimsRepository,
  type ContentItemsRepository,
  type UploadClaimsRepository,
} from '@/features/content-items';
import { createMockEnginesRepository, createPostgresEnginesRepository, type EnginesRepository } from '@/features/engines';
import {
  createMockLanguagesRepository,
  createPostgresLanguagesRepository,
  type LanguagesRepository,
} from '@/features/languages';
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
import {
  createMockPhonicsRepository,
  createPostgresPhonicsRepository,
  type PhonicsRepository,
} from '@/features/phonics';
import {
  createMockPreviewsRepository,
  createPostgresPreviewsRepository,
  type PreviewsRepository,
} from '@/features/previews';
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
import { createMockUsersRepository, createPostgresUsersRepository, type UsersRepository } from '@/features/users';
import type { Database } from '@/shared/db/client';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';

export interface Repositories {
  engines: EnginesRepository;
  languages: LanguagesRepository;
  contentItems: ContentItemsRepository;
  uploadClaims: UploadClaimsRepository;
  manifests: ManifestsRepository;
  users: UsersRepository;
  mcpTokens: McpTokensRepository;
  publishing: PublishingRepository;
  sessions: SessionsRepository;
  previews: PreviewsRepository;
  /** Graphemes, phonemes, sounds and words (spec 009). */
  phonics: PhonicsRepository;
  /** Blob storage (ZIPs, icons). Not a repository, but swapped the same way. */
  objects: ObjectStore;
}

/**
 * Available data sources: `mock` (in-memory, seeded from each feature's fixtures; no database) and `postgres`
 * (every repository on one database client; spec 008). Selected with `DATA_SOURCE`.
 */
export const DATA_SOURCES = ['mock', 'postgres'] as const;
export type DataSource = (typeof DATA_SOURCES)[number];

/** Fresh, independent in-memory repositories seeded from each feature's fixtures. */
export const createMockRepositories = (): Repositories => ({
  engines: createMockEnginesRepository(),
  languages: createMockLanguagesRepository(),
  contentItems: createMockContentItemsRepository(),
  uploadClaims: createMockUploadClaimsRepository(),
  manifests: createMockManifestsRepository(),
  users: createMockUsersRepository(),
  mcpTokens: createMockMcpTokensRepository(),
  publishing: createMockPublishingRepository(),
  sessions: createMockSessionsRepository(),
  previews: createMockPreviewsRepository(),
  phonics: createMockPhonicsRepository(),
  objects: createMemoryObjectStore(contentItemBlobs()),
});

/** Every repository on Postgres. Blobs stay in an object store (the server passes the local one). */
export const createPostgresRepositories = (db: Database): Repositories => ({
  engines: createPostgresEnginesRepository(db),
  languages: createPostgresLanguagesRepository(db),
  contentItems: createPostgresContentItemsRepository(db),
  uploadClaims: createPostgresUploadClaimsRepository(db),
  manifests: createPostgresManifestsRepository(db),
  users: createPostgresUsersRepository(db),
  mcpTokens: createPostgresMcpTokensRepository(db),
  publishing: createPostgresPublishingRepository(db),
  sessions: createPostgresSessionsRepository(db),
  previews: createPostgresPreviewsRepository(db),
  phonics: createPostgresPhonicsRepository(db),
  objects: createMemoryObjectStore(contentItemBlobs()),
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
