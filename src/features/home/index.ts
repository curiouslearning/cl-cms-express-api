// The Home page summary (issue #111, F24): what needs attention across the language library, games and the next
// Publish, in one read. A read model: no table, no write route; every source is a port wired in src/app.ts.
import type { Router } from 'express';
import { createHomeRouter } from './home.routes';
import { createHomeService, type HomeAppList, type HomeDeps } from './home.service';

/** Composition root: the read-only router, mounted at /api/home. */
export function homeModule<L extends HomeAppList>(deps: HomeDeps<L>): Router {
  return createHomeRouter(createHomeService(deps));
}

export type { HomeAppList, HomeDeps, HomeService } from './home.service';
export type { HomeSummary } from './home.types';
