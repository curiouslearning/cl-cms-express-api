import express, { type Express } from 'express';
import { contentItemsModule } from '@/features/content-items';
import { enginesModule } from '@/features/engines';
import { createHealthRouter } from '@/features/health/health.routes';
import { languagesModule } from '@/features/languages';
import { learnersModule } from '@/features/learners';
import { manifestsModule } from '@/features/manifests';
import { mcpTokensModule } from '@/features/mcp-tokens';
import { publishingModule } from '@/features/publishing';
import { usersModule } from '@/features/users';
import { requireAuth, type AuthProvider } from '@/shared/auth/auth';
import type { Repositories } from '@/shared/data/repositories';
import type { Db } from '@/shared/db/client';
import { createCors, type CorsOptions } from '@/shared/http/cors';
import { errorHandler, notFoundHandler } from '@/shared/http/error-handler';
import { securityHeaders } from '@/shared/http/security-headers';

export interface AppDeps {
  db: Db;
  repositories: Repositories;
  auth: AuthProvider;
  cors: CorsOptions;
  /** Express `trust proxy` hop count. */
  trustProxy?: number;
  /** Send Strict-Transport-Security (production behind HTTPS). */
  hsts?: boolean;
}

export function createApp({ db, repositories: repos, auth, cors, trustProxy = 0, hsts = false }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders({ hsts }));
  app.use(createCors(cors));
  app.use(express.json({ limit: '100kb' }));

  app.use('/health', createHealthRouter());
  app.use('/api/learners', learnersModule(db));

  // Cross-feature ports are wired here so features never import each other's internals.
  const manifests = manifestsModule({
    repository: repos.manifests,
    engines: repos.engines,
    languages: repos.languages,
    contentItems: repos.contentItems,
    onDeleted: (deletedId, fallbackId) => repos.users.reassignAutoAddManifest(deletedId, fallbackId),
  });
  const engines = enginesModule(repos.engines);
  const users = usersModule({ repository: repos.users, manifestExists: manifests.exists });

  // Every CMS route below requires a signed-in, allowlisted user.
  const api = express.Router();
  api.use(requireAuth(auth));
  api.use('/me', users.me);
  api.use('/users', users.users);
  api.use('/engines', engines.engines);
  api.use('/engine-slugs', engines.engineSlugs);
  api.use(
    '/languages',
    languagesModule({
      repository: repos.languages,
      listLangContent: () => repos.contentItems.findAll({ kind: 'lang' }),
    }),
  );
  api.use(
    '/content-items',
    contentItemsModule({
      repository: repos.contentItems,
      engines: repos.engines,
      languages: repos.languages,
      listPinnedVersions: manifests.pinnedVersions,
    }),
  );
  api.use('/manifests', manifests.router);
  api.use('/mcp-tokens', mcpTokensModule({ repository: repos.mcpTokens }));
  api.use(
    '/publishing',
    publishingModule({
      repository: repos.publishing,
      contentItems: repos.contentItems,
      manifests: repos.manifests,
      languages: repos.languages,
    }),
  );
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
