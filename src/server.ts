import { createApp, startCms } from '@/app';
import { appOptionsFromEnv } from '@/config/app-options';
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
// Set by the shutdown controller; readiness answers 503 from then on.
let draining = false;

// X-Mock-User is never honoured by the server entry (only the Jest harness enables it): see appOptionsFromEnv.
const app = createApp({
  db,
  repositories,
  ...appOptionsFromEnv(env),
  logger,
  readiness: { isDraining: () => draining },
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
