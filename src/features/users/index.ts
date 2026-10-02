import type { Router } from 'express';
import { createMeRouter, createUsersRouter } from './users.routes';
import { createUsersService, type UsersServiceDeps } from './users.service';

export { createTestHeaderStrategy, MOCK_USER_HEADER } from './users.auth.mock';
export { MOCK_USERS } from './users.fixtures';
export type { UserRecord, UsersRepository } from './users.repository';
export { createMockUsersRepository } from './users.repository.mock';
export type { Me, User } from './users.types';

export interface UsersModule {
  users: Router;
  me: Router;
}

/** Composition root for the users feature (allowlist + current user). */
export function usersModule(deps: UsersServiceDeps): UsersModule {
  const service = createUsersService(deps);
  return { users: createUsersRouter(service), me: createMeRouter(service) };
}
