import type { AuthStrategy } from '@/shared/auth/auth';
import type { UserDirectory } from './users.directory';

export const MOCK_USER_HEADER = 'x-mock-user';

export interface TestHeaderOptions {
  users: Pick<UserDirectory, 'findAllowlisted'>;
  /** Identity used when no `X-Mock-User` header is sent; null means anonymous. */
  defaultEmail: string | null;
}

/**
 * Test identity: trusts `X-Mock-User: <email>` (or the default) and takes the id and role from the allowlist; a
 * removed user is denied. Counts as a session credential. Never enable outside tests and development.
 */
export function createTestHeaderStrategy({ users, defaultEmail }: TestHeaderOptions): AuthStrategy {
  return async (headers) => {
    const email = (headers.get(MOCK_USER_HEADER) ?? defaultEmail)?.trim().toLowerCase();
    if (!email) return { kind: 'skip' };
    const user = await users.findAllowlisted(email);
    return user ? { kind: 'user', user: { id: user.id, email: user.email, role: user.role, credential: 'session' } } : { kind: 'deny' };
  };
}
