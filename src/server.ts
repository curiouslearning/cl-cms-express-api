import { createApp } from '@/app';
import { loadEnv } from '@/config/env';
import { createTestHeaderStrategy } from '@/features/users';
import { createAuthProvider } from '@/shared/auth/auth';
import { createRepositories } from '@/shared/data/repositories';
import { createDb } from '@/shared/db/client';

const env = loadEnv();
const { db, close } = createDb(env.DATABASE_URL, env.MIGRATIONS_DIR);
const repositories = createRepositories(env.DATA_SOURCE);
const isProduction = env.NODE_ENV === 'production';

const app = createApp({
  db,
  repositories,
  auth: createAuthProvider([
    createTestHeaderStrategy({ users: repositories.users, defaultEmail: env.MOCK_AUTH_DEFAULT_USER || null }),
  ]),
  cors: { allowedOrigins: env.CORS_ORIGINS, allowLocalhost: !isProduction },
  trustProxy: env.TRUST_PROXY,
  hsts: isProduction,
});

const server = app.listen(env.PORT, () => {
  console.log(
    `Server listening on http://localhost:${String(env.PORT)} (${env.NODE_ENV}, data: ${env.DATA_SOURCE}, auth: ${env.AUTH_PROVIDER})`,
  );
});

const shutdown = (signal: NodeJS.Signals): void => {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    close();
    process.exit(0);
  });
  // Don't hang forever on keep-alive connections.
  setTimeout(() => process.exit(1), 10_000).unref();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
