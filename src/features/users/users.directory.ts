import type { UsersById } from '@/shared/auth/auth';
import { isActive, type UserRecord, type UsersRepository } from './users.repository';

/**
 * The views of the users every other feature reads (research R5). The allowlist (`findAllowlisted`,
 * `listAllowlisted`) leaves deactivated users out, so every credential (session, bearer token, the Claude connector,
 * the test header) refuses a removed user in one place; `usersById` still answers them, inactive.
 */
export interface UserDirectory {
  /** The active user with this email (any case); undefined when unknown or removed. */
  findAllowlisted: (email: string) => Promise<UserRecord | undefined>;
  /** Every active user, by email. */
  listAllowlisted: () => Promise<UserRecord[]>;
  usersById: UsersById;
}

export function createUserDirectory(repository: Pick<UsersRepository, 'findAll' | 'findByEmail' | 'findByIds'>): UserDirectory {
  return {
    findAllowlisted: async (email) => {
      const row = await repository.findByEmail(email);
      return row && isActive(row) ? row : undefined;
    },
    listAllowlisted: async () => (await repository.findAll()).filter(isActive),
    usersById: async (ids) =>
      (await repository.findByIds(ids)).map((row) => ({ id: row.id, email: row.email, active: isActive(row) })),
  };
}
