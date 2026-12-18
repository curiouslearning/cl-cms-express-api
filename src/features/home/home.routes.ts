import { Router } from 'express';
import type { HomeService } from './home.service';

/**
 * Mounted at /api/home (signed-in). One read with no role guard: every signed-in role sees what needs attention; the
 * fixes happen on the pages the Home page links to (issue #111).
 */
export function createHomeRouter(service: HomeService): Router {
  const router = Router();

  router.get('/summary', async (_req, res) => {
    res.json(await service.summary());
  });

  return router;
}
