import express, { type Express, type RequestHandler, type Router } from 'express';
import { contentItemsModule } from '@/features/content-items';
import { enginesModule } from '@/features/engines';
import { createHealthRouter } from '@/features/health/health.routes';
import { languagesModule } from '@/features/languages';
import { learnersModule } from '@/features/learners';
import { manifestsModule } from '@/features/manifests';
import { mcpTokensModule } from '@/features/mcp-tokens';
import { publishingModule } from '@/features/publishing';
import { usersModule } from '@/features/users';
import { requireAuth, requireSession, type AuthProvider } from '@/shared/auth/auth';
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

/**
 * `public` = no credential; `signed-in` = a session or a bearer token;
 * `session` = a signed-in session only (token and user management).
 */
export type Access = 'public' | 'signed-in' | 'session';

/** One resource mounted on the app. The contract test compares this table with docs/openapi.yaml. */
export interface Mount {
  path: string;
  access: Access;
  router: Router;
}

/** Composition root: builds every feature and wires cross-feature ports. */
export function buildMounts({ db, repositories: repos }: Pick<AppDeps, 'db' | 'repositories'>): Mount[] {
  const manifests = manifestsModule({
    repository: repos.manifests,
    engines: repos.engines,
    languages: repos.languages,
    contentItems: repos.contentItems,
    onDeleted: (deletedId, fallbackId) => repos.users.reassignAutoAddManifest(deletedId, fallbackId),
  });
  const engines = enginesModule(repos.engines);
  const users = usersModule({ repository: repos.users, manifestExists: manifests.exists });

  return [
    { path: '/health', access: 'public', router: createHealthRouter() },
    { path: '/api/learners', access: 'public', router: learnersModule(db) },
    { path: '/api/me', access: 'signed-in', router: users.me },
    { path: '/api/users', access: 'session', router: users.users },
    { path: '/api/engines', access: 'signed-in', router: engines.engines },
    { path: '/api/engine-slugs', access: 'signed-in', router: engines.engineSlugs },
    {
      path: '/api/languages',
      access: 'signed-in',
      router: languagesModule({
        repository: repos.languages,
        listLangContent: () => repos.contentItems.findAll({ kind: 'lang' }),
      }),
    },
    {
      path: '/api/content-items',
      access: 'signed-in',
      router: contentItemsModule({
        repository: repos.contentItems,
        engines: repos.engines,
        languages: repos.languages,
        listPinnedVersions: manifests.pinnedVersions,
      }),
    },
    { path: '/api/manifests', access: 'signed-in', router: manifests.router },
    { path: '/api/mcp-tokens', access: 'session', router: mcpTokensModule({ repository: repos.mcpTokens }) },
    {
      path: '/api/publishing',
      access: 'signed-in',
      router: publishingModule({
        repository: repos.publishing,
        contentItems: repos.contentItems,
        manifests: repos.manifests,
        languages: repos.languages,
      }),
    },
  ];
}

const guardsFor = (access: Access, auth: AuthProvider): RequestHandler[] => {
  if (access === 'public') return [];
  const signedIn = requireAuth(auth);
  return access === 'session' ? [signedIn, requireSession()] : [signedIn];
};

export function createApp(deps: AppDeps): Express {
  const { auth, cors, trustProxy = 0, hsts = false } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders({ hsts }));
  app.use(createCors(cors));
  app.use(express.json({ limit: '100kb' }));

  for (const { path, access, router } of buildMounts(deps)) {
    app.use(path, ...guardsFor(access, auth), router);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
