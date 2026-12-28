import type { AppDeps } from '@/app';
import type { Env } from './env';

/** The createApp options the server entry derives from the environment (everything except wiring). */
export type ServerAppOptions = Pick<
  AppDeps,
  'authProvider' | 'firebase' | 'testIdentity' | 'secureCookies' | 'cors' | 'trustProxy' | 'hsts' | 'rateLimits' | 'publicApiBase' | 'mcp' | 'libraryUpsert' | 'packLimits' | 'reviewersEnabled'
>;

/** What `startCms` does before serving, from the environment. */
export interface ServerStartOptions {
  /** CMS_DEPLOYMENT=test (exactly): add the M23 test admins to the allowlist. */
  seedTestAllowlist: boolean;
}

export const startOptionsFromEnv = (env: Pick<Env, 'CMS_DEPLOYMENT'>): ServerStartOptions => ({
  seedTestAllowlist: env.CMS_DEPLOYMENT === 'test',
});

/**
 * Pure mapping from the validated environment to app options. The `X-Mock-User` test identity is never enabled
 * here, whatever NODE_ENV says: only the Jest test harness (`test/support/test-app.ts`) turns it on, so a server
 * started with NODE_ENV=test cannot be impersonated through a header.
 */
export function appOptionsFromEnv(env: Env): ServerAppOptions {
  const isProduction = env.NODE_ENV === 'production';
  return {
    authProvider: env.AUTH_PROVIDER,
    // Google's live signing keys and the real clock (createGoogleKeyStore defaults).
    firebase: env.firebase ? { config: env.firebase } : undefined,
    testIdentity: undefined,
    secureCookies: isProduction,
    cors: { allowedOrigins: env.CORS_ORIGINS, allowLocalhost: !isProduction },
    trustProxy: env.TRUST_PROXY,
    hsts: isProduction,
    rateLimits: { enabled: env.RATE_LIMIT_ENABLED, max: env.RATE_LIMIT_MAX, authMax: env.RATE_LIMIT_AUTH_MAX, oauthMax: env.RATE_LIMIT_OAUTH_MAX },
    publicApiBase: env.PUBLIC_API_BASE,
    mcp: { enabled: env.MCP_ENABLED, rateMax: env.MCP_RATE_MAX, writeRateMax: env.MCP_WRITE_RATE_MAX, maxResultBytes: env.MCP_MAX_RESULT_BYTES },
    reviewersEnabled: env.REVIEWERS_ENABLED,
    libraryUpsert: { concurrency: env.MCP_UPSERT_CONCURRENCY },
    packLimits: { maxFiles: env.PACK_MAX_FILES, maxBytes: env.PACK_MAX_BYTES },
  };
}
