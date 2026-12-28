import type { Router } from 'express';
import { createUsersRouter } from './users.routes';
import { createUsersService, type UsersServiceDeps } from './users.service';

export { createTestHeaderStrategy, MOCK_USER_HEADER } from './users.auth.mock';
export { createUserDirectory, type UserDirectory } from './users.directory';
export { MOCK_USER_IDS, MOCK_USERS } from './users.fixtures';
export type { UserRecord, UsersRepository } from './users.repository';
export { createMockUsersRepository } from './users.repository.mock';
export { createPostgresUsersRepository, removeReviewLanguage, seedUsers } from './users.repository.postgres';
export { usersTable } from './users.schema';
export { ensureTestAllowlist, TEST_ENVIRONMENT_ADMINS } from './users.test-seed';
export type { User } from './users.types';

/** Composition root for the users feature (the allowlist). */
export function usersModule(deps: UsersServiceDeps): Router {
  return createUsersRouter(createUsersService(deps));
}
