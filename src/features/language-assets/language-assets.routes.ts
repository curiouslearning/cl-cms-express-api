import { Router } from 'express';
import { z } from 'zod';
import type { LanguageAssetsService } from './language-assets.service';

const paramsSchema = z.object({ code: z.string().trim().min(1).max(64) });

/** Mounted at /api/languages (signed-in), next to the languages feature's own routes (CLT-130, PIN P8). */
export function createLanguageAssetsRouter(service: Pick<LanguageAssetsService, 'get'>): Router {
  const router = Router();

  router.get('/:code/assets', async (req, res) => {
    const { code } = paramsSchema.parse(req.params);
    res.json(await service.get(code));
  });

  return router;
}
