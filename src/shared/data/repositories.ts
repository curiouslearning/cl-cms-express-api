// The single swap point between mock data and real data access. Aggregates feature ports the
// way src/shared/db/schema.ts aggregates tables; contains no business logic.
import {
  contentItemBlobs,
  createMockContentItemsRepository,
  createMockUploadClaimsRepository,
  type ContentItemsRepository,
  type UploadClaimsRepository,
} from '@/features/content-items';
import { createMockEnginesRepository, type EnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository, type LanguagesRepository } from '@/features/languages';
import { createMockManifestsRepository, type ManifestsRepository } from '@/features/manifests';
import { createMockMcpTokensRepository, type McpTokensRepository } from '@/features/mcp-tokens';
import { createMockPublishingRepository, type PublishingRepository } from '@/features/publishing';
import { createMockPreviewsRepository, type PreviewsRepository } from '@/features/previews';
import { createMockSessionsRepository, type SessionsRepository } from '@/features/session';
import { createMockUsersRepository, type UsersRepository } from '@/features/users';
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
  /** Blob storage (ZIPs, icons). Not a repository, but swapped the same way. */
  objects: ObjectStore;
}

/**
 * Available data sources. To wire real API calls, add a key here (e.g. `api`) with a factory
 * that returns real repositories, then select it with `DATA_SOURCE`.
 */
export const DATA_SOURCES = ['mock'] as const;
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
  objects: createMemoryObjectStore(contentItemBlobs()),
});

const factories: Record<DataSource, () => Repositories> = {
  mock: createMockRepositories,
};

/**
 * Builds the repositories for a data source. `overrides` swaps individual features, so real
 * implementations can replace mocks one feature at a time.
 */
export function createRepositories(source: DataSource, overrides: Partial<Repositories> = {}): Repositories {
  return { ...factories[source](), ...overrides };
}
