import { Router } from 'express';
import type { LibraryReadService } from './library.read.service';
import { listQuerySchema, summaryQuerySchema } from './library.validation';

/** Mounted at /api/library: the unified read API (spec 019). Reads need a signed-in user, nothing more. */
export function createLibraryRouter(read: LibraryReadService): Router {
  const router = Router();

  router.get('/summary', async (req, res) => {
    res.json(await read.summary(summaryQuerySchema.parse(req.query).language));
  });

  router.get('/assets', async (req, res) => {
    res.json(await read.list(listQuerySchema.parse(req.query)));
  });

  return router;
}
