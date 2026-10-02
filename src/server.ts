import { createApp, startCms } from '@/app';
import { loadEnv } from '@/config/env';
import { contentItemBlobs } from '@/features/content-items';
import { createRepositories } from '@/shared/data/repositories';
import { createLogger } from '@/shared/http/logging';
import { loadEnvFile } from '@/shared/runtime/env-file';
import { createLocalObjectStore } from '@/shared/storage/object-store';
import { createDb } from '@/shared/db/client';

// Before validation: `.env` (or ENV_FILE) fills in what the real environment does not set.
loadEnvFile(process.env['ENV_FILE'] ?? '.env');
const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL });
const { db, close } = createDb(env.DATABASE_URL, env.MIGRATIONS_DIR);
const repositories = createRepositories(env.DATA_SOURCE, {
  // Mock blobs live on disk in development so uploads survive restarts; seeds are written once.
  objects: createLocalObjectStore(env.OBJECT_STORE_DIR, contentItemBlobs()),
});
const isProduction = env.NODE_ENV === 'production';

const app = createApp({
  db,
  repositories,
  authProvider: env.AUTH_PROVIDER,
  // X-Mock-User is a test-only identity; everyone else signs in through POST /api/session.
  testIdentity: env.NODE_ENV === 'test' ? { defaultEmail: null } : undefined,
  secureCookies: isProduction,
  cors: { allowedOrigins: env.CORS_ORIGINS, allowLocalhost: !isProduction },
  trustProxy: env.TRUST_PROXY,
  hsts: isProduction,
  logger,
  rateLimits: { enabled: env.RATE_LIMIT_ENABLED, max: env.RATE_LIMIT_MAX, authMax: env.RATE_LIMIT_AUTH_MAX },
});

await startCms({ repositories });

const server = app.listen(env.PORT, () => {
  logger.info('server listening', {
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    dataSource: env.DATA_SOURCE,
    authProvider: env.AUTH_PROVIDER,
  });
});

const shutdown = (signal: NodeJS.Signals): void => {
  logger.info('shutting down', { signal });
  server.close(() => {
    close();
    process.exit(0);
  });
  // Don't hang forever on keep-alive connections.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
