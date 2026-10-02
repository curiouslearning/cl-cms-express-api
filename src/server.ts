import { createApp, startCms } from '@/app';
import { loadEnv } from '@/config/env';
import { contentItemBlobs } from '@/features/content-items';
import { createRepositories } from '@/shared/data/repositories';
import { createLogger } from '@/shared/http/logging';
import { loadEnvFile } from '@/shared/runtime/env-file';
import { createShutdown } from '@/shared/runtime/shutdown';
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
// Set by the shutdown controller; readiness answers 503 from then on.
let draining = false;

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
  readiness: { isDraining: () => draining },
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

const onSignal = createShutdown({
  server,
  drain: () => {
    draining = true;
  },
  close,
  timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  exit: (code) => process.exit(code),
  logger,
});

process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);
