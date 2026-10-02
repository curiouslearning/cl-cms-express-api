import type { AuthStrategy } from '@/shared/auth/auth';
import type { UsersRepository } from './users.repository';

export const MOCK_USER_HEADER = 'x-mock-user';

export interface TestHeaderOptions {
  users: Pick<UsersRepository, 'findByEmail'>;
  /** Identity used when no `X-Mock-User` header is sent; null means anonymous. */
  defaultEmail: string | null;
}

/**
 * Test identity: trusts `X-Mock-User: <email>` (or the default) and takes the role from the
 * allowlist. Counts as a session credential. Never enable outside tests and development.
 */
export function createTestHeaderStrategy({ users, defaultEmail }: TestHeaderOptions): AuthStrategy {
  return async (headers) => {
    const email = (headers.get(MOCK_USER_HEADER) ?? defaultEmail)?.trim().toLowerCase();
    if (!email) return { kind: 'skip' };
    const user = await users.findByEmail(email);
    return user ? { kind: 'user', user: { email: user.email, role: user.role, credential: 'session' } } : { kind: 'deny' };
  };
}
