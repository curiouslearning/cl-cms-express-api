import type { AuthProvider } from '@/shared/auth/auth';
import type { UsersRepository } from './users.repository';

export const MOCK_USER_HEADER = 'x-mock-user';

export interface MockAuthOptions {
  users: Pick<UsersRepository, 'findByEmail'>;
  /** Identity used when no `X-Mock-User` header is sent; null means anonymous. */
  defaultEmail: string | null;
}

/**
 * Development-only identity: trusts `X-Mock-User: <email>` (or the default) and takes the role
 * from the allowlist. Never enable outside development; replace with the real session/token
 * provider through `createApp({ auth })`.
 */
export function createMockAuthProvider({ users, defaultEmail }: MockAuthOptions): AuthProvider {
  return {
    authenticate: async (headers) => {
      const email = (headers.get(MOCK_USER_HEADER) ?? defaultEmail)?.trim().toLowerCase();
      if (!email) return null;
      const user = await users.findByEmail(email);
      return user ? { email: user.email, role: user.role } : null;
    },
  };
}
