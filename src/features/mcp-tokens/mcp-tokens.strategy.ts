import type { AuthStrategy } from '@/shared/auth/auth';
import { resolveTokenPrincipal, type TokenPrincipalDeps } from './mcp-tokens.principal';

export type BearerStrategyDeps = TokenPrincipalDeps;

/**
 * `Authorization: Bearer crmcp_…` → token → owner, re-checked on every request. The role is
 * capped by both the token's permission and the owner's current role (see `mcp-tokens.principal.ts`).
 */
export function createBearerStrategy(deps: BearerStrategyDeps): AuthStrategy {
  const resolve = resolveTokenPrincipal(deps);
  return async (headers) => {
    const outcome = await resolve(headers);
    if (outcome.kind === 'none') return { kind: 'skip' };
    if (outcome.kind === 'invalid') return { kind: 'deny' };
    return { kind: 'user', user: outcome.principal.user };
  };
}
