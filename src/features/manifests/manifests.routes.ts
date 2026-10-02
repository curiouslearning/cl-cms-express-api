import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { ManifestsService } from './manifests.service';
import {
  createManifestSchema,
  manifestIdParamsSchema,
  updateManifestSchema,
  validateEntriesSchema,
} from './manifests.validation';

/** Mounted at /api/manifests. */
export function createManifestsRouter(service: ManifestsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (_req, res) => {
    res.json(await service.list());
  });

  // Dry run: resolve unsaved editor entries without persisting anything.
  router.post('/validation', async (req, res) => {
    const { entries } = validateEntriesSchema.parse(req.body);
    res.json(await service.validate(entries));
  });

  router.get('/:id', async (req, res) => {
    const { id } = manifestIdParamsSchema.parse(req.params);
    res.json(await service.get(id));
  });

  router.post('/', editorOnly, async (req, res) => {
    const created = await service.create(createManifestSchema.parse(req.body), currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = manifestIdParamsSchema.parse(req.params);
    res.json(await service.update(id, updateManifestSchema.parse(req.body), currentUser(req).email));
  });

  router.delete('/:id', editorOnly, async (req, res) => {
    const { id } = manifestIdParamsSchema.parse(req.params);
    await service.remove(id);
    res.status(204).end();
  });

  return router;
}
