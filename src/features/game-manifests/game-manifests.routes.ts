import { Router } from 'express';
import { languageCodeParamsSchema } from '@/features/languages';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { GameManifestsService } from './game-manifests.service';
import {
  createGameManifestSchema,
  expectedVersionQuerySchema,
  gameManifestParamsSchema,
  listGameManifestsQuerySchema,
  readGameManifestQuerySchema,
  updateGameManifestSchema,
} from './game-manifests.validation';

/**
 * Mounted at /api/game-manifests (signed-in, #121). Anyone signed in reads; editors change (edit tokens too, as on the
 * other editor routes: nothing reaches phones before a signed-in Publish).
 */
export function createGameManifestsRouter(service: GameManifestsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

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

  router.post('/', editorOnly, async (req, res) => {
    const input = createGameManifestSchema.parse(req.body);
    const created = await service.create(input, currentUser(req).email);
    res.status(201).location(`/api/game-manifests/${created.id}`).json(created);
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const input = updateGameManifestSchema.parse(req.body);
    res.json(await service.update(id, input, currentUser(req).email));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = gameManifestParamsSchema.parse(req.params);
    const { expectedVersion } = expectedVersionQuerySchema.parse(req.query);
    await service.remove(id, expectedVersion);
    res.status(204).end();
  });

  return router;
}
