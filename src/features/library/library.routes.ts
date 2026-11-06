import { Router } from 'express';
import type { LibraryReadService } from './library.read.service';
import { idParamsSchema, listQuerySchema, summaryQuerySchema } from './library.validation';

/** Mounted at /api/library: the unified read API (spec 019). Reads need a signed-in user, nothing more. */
export function createLibraryRouter(read: LibraryReadService): Router {
  const router = Router();

  router.get('/summary', async (req, res) => {
    res.json(await read.summary(summaryQuerySchema.parse(req.query).language));
  });

  router.get('/assets', async (req, res) => {
    res.json(await read.list(listQuerySchema.parse(req.query)));
  });

  router.get('/assets/:id/usages', async (req, res) => {
    res.json(await read.usages(idParamsSchema.parse(req.params).id));
  });

  router.get('/assets/:id', async (req, res) => {
    res.json(await read.detail(idParamsSchema.parse(req.params).id));
  });

  return router;
}
