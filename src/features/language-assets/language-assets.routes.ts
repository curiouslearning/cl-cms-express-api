import { Router } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import type { LanguageAssetsService } from './language-assets.service';

/**
 * Mounted at /api/languages (signed-in), next to the languages feature's own routes (CLT-130, PIN P8). The code is
 * parsed as those routes parse it: trimmed, lower-cased, then letters, digits and hyphens only.
 */
export function createLanguageAssetsRouter(service: Pick<LanguageAssetsService, 'get'>): Router {
  const router = Router();

  router.get('/:code/assets', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    res.json(await service.get(code));
  });

  return router;
}
