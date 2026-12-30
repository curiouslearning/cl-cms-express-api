import { createApp, startCms } from '@/app';
import { appOptionsFromEnv, startOptionsFromEnv } from '@/config/app-options';
import { contentConfigOf, loadEnvOrExit, objectStoreConfigOf, warnIfPoolIsTight } from '@/config/env';
import { contentItemBlobs } from '@/features/content-items';
import { DeveloperSpecLoadError } from '@/features/developer-spec';
import { assertContentKey } from '@/features/v2-format';
import { createCdnPurger } from '@/shared/cdn/cloudflare-cdn-purger';
import { createRepositories } from '@/shared/data/repositories';
import { closeDatabase, openDatabase, type DatabaseHandle } from '@/shared/db/client';
import { describeDatabaseError, markDatabaseDeployment } from '@/shared/db/startup';
import { createLogger } from '@/shared/http/logging';
import { loadEnvFile } from '@/shared/runtime/env-file';
import { createShutdown } from '@/shared/runtime/shutdown';
import { contentTargetOf, createConfiguredObjectStore } from '@/shared/storage/object-store-config';

// Before validation: `.env` (or ENV_FILE) fills in what the real environment does not set.
loadEnvFile(process.env['ENV_FILE'] ?? '.env');
// Invalid configuration: one line, no stack trace, exit 1. LOG_LEVEL may be the invalid variable, hence level error.
const env = loadEnvOrExit(process.env, {
  logger: createLogger({ level: 'error' }),
  exit: (code) => process.exit(code),
});
const logger = createLogger({ level: env.LOG_LEVEL });
// One warning when the pool fits the library imports with nothing to spare (CLT-163); it needs the real logger.
warnIfPoolIsTight(env, logger);
// DATA_SOURCE=postgres: one pool for the process, by DATABASE_URL or through the Cloud SQL connector (spec 013). The
// connector loads the instance's metadata here; a pool connects at the first query.
let database: DatabaseHandle | null = null;
if (env.database) {
  try {
    database = await openDatabase(env.database, { logger });
  } catch (error: unknown) {
    logger.error('start-up failed', { err: describeDatabaseError(error, env.database) });
    process.exit(1);
  }
}
const repositories = createRepositories(env.DATA_SOURCE, {
  db: database?.db,
  // Files live on disk in development (uploads survive restarts; seeds are written once) or in the GCS bucket.
  overrides: {
    objects: await createConfiguredObjectStore(objectStoreConfigOf(env), { seed: contentItemBlobs() }),
    // Public content (spec 027): the fixed folder data/content or the bucket GCS_CONTENT_BUCKET; never seeded.
    contentObjects: await createConfiguredObjectStore(contentConfigOf(env).storeConfig, { assertKey: assertContentKey }),
  },
});
// Set by the shutdown controller; readiness answers 503 from then on.
let draining = false;
// Aborted by the shutdown controller too: running pack extractions stop and clean up (spec 028, FR-017).
const shutdown = new AbortController();

// X-Mock-User is never honoured by the server entry (only the Jest harness enables it): see appOptionsFromEnv.
let app: ReturnType<typeof createApp>;
try {
  app = createApp({
    repositories,
    ...appOptionsFromEnv(env),
    logger,
    shutdownSignal: shutdown.signal,
    // Recorded on each revision (spec 032 research R12): the GCS content bucket's name, or `local` for the folder.
    revisions: {
      contentTarget: contentTargetOf(contentConfigOf(env).storeConfig),
      // Git Issue #49: does nothing until the three settings are set.
      purger: createCdnPurger(
        {
          zoneId: env.CLOUDFLARE_ZONE_ID,
          token: env.CLOUDFLARE_CACHE_PURGE_TOKEN,
          publicBaseUrl: env.CONTENT_PUBLIC_BASE_URL,
        },
        { logger },
      ),
    },
    // Postgres mode: readiness also runs `select 1` (within the 2 s readiness timeout).
    readiness: { isDraining: () => draining, checks: database ? { database: database.ping } : {} },
  });
} catch (error: unknown) {
  // A missing or broken game developer spec document (CLT-131): say which in one line (no stack trace) and stop.
  if (!(error instanceof DeveloperSpecLoadError)) throw error;
  logger.error('start-up failed', { err: error.message });
  await database?.close();
  process.exit(1);
}

try {
  // CMS_DEPLOYMENT=test also adds the M23 test admins to the allowlist.
  await startCms({ repositories, ...startOptionsFromEnv(env), publicApiBase: env.PUBLIC_API_BASE, logger });
  // Seed and reset refuse a marked database, however they reach it (spec 015 T004).
  if (database) await markDatabaseDeployment({ db: database.db, deployment: env.CMS_DEPLOYMENT, logger });
} catch (error: unknown) {
  // Without its data the server cannot serve: say why in one line (no stack trace, no password) and stop.
  if (!env.database) throw error;
  logger.error('start-up failed', { err: describeDatabaseError(error, env.database) });
  await database?.close();
  process.exit(1);
}

// Express 5 passes a listen error (port in use, no permission) to this callback: stop with exit 1 rather than log
// "server listening" and run with no socket (Git Issue #74).
const server = app.listen(env.PORT, (error?: Error) => {
  if (error) {
    logger.error('start-up failed', { err: `cannot listen on port ${String(env.PORT)}: ${error.message}` });
    // As the other start-up failures do: close the database pool, then stop.
    void (async () => {
      await database?.close();
      process.exit(1);
    })();
    return;
  }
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
    shutdown.abort();
  },
  timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  exit: (code) => process.exit(code),
  logger,
  // The pool and the Cloud SQL connector (spec 013), after in-flight requests finished.
  close: closeDatabase(database),
});

process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);
