import { Router } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import type { GameManifestsService } from './game-manifests.service';
import { gameManifestParamsSchema, listGameManifestsQuerySchema, readGameManifestQuerySchema } from './game-manifests.validation';

/** Mounted at /api/game-manifests (signed-in, #121). Anyone signed in reads. */
export function createGameManifestsRouter(service: GameManifestsService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { language, purpose } = listGameManifestsQuerySchema.parse(req.query);
    res.json({ items: await service.list({ ...(language === undefined ? {} : { langCode: language }), ...(purpose === undefined ? {} : { purpose }) }) });
  });

  router.get('/language/:code', async (req, res) => {
    const { code } = languageCodeParamsSchema.parse(req.params);
    readGameManifestQuerySchema.parse(req.query);
    res.json(await service.getLanguage(code));
  });

  router.get('/:id', async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    readGameManifestQuerySchema.parse(req.query);
    res.json(await service.get(id));
  });

  return router;
}
