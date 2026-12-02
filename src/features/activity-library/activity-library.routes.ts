import { Router } from 'express';
import type { ActivityLibraryService } from './activity-library.service';
import { engineParamsSchema, languageTierParamsSchema, languageTierQuerySchema } from './activity-library.validation';

/**
 * Mounted at /api/activity-library (signed-in). Reads only, with no role guard: "everyone can see, not everyone can
 * change" (CLT-132). The page's changes go through the existing editor-only routes.
 */
export function createActivityLibraryRouter(service: ActivityLibraryService): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await service.tree());
  });

  router.get('/:engine', async (req, res) => {
    const { engine } = engineParamsSchema.parse(req.params);
    res.json(await service.engine(engine));
  });

  router.get('/:engine/languages/:code', async (req, res) => {
    const { engine, code } = languageTierParamsSchema.parse(req.params);
    const { book } = languageTierQuerySchema.parse(req.query);
    res.json(await service.lang(engine, book ?? null, code));
  });

  return router;
}
