import { Router } from 'express';
import { ADMIN_ROLES, currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { AppsService } from './apps.service';
import {
  contentListQuerySchema,
  contentParamsSchema,
  createAppSchema,
  createContentSchema,
  idParamsSchema,
  updateAppSchema,
  updateContentSchema,
} from './apps.validation';

/** Mounted at /api/apps (signed-in; JSON bodies up to 5 MB, parsed after authentication). */
export function createAppsRouter(service: AppsService): Router {
  const router = Router();
  const adminOnly = requireRole(ADMIN_ROLES);
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (_req, res) => {
    res.json(await service.listApps());
  });

  router.post('/', adminOnly, async (req, res) => {
    const created = await service.createApp(createAppSchema.parse(req.body), currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.get('/:id', async (req, res) => {
    res.json(await service.getApp(idParamsSchema.parse(req.params).id));
  });

  router.patch('/:id', adminOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.updateApp(id, updateAppSchema.parse(req.body)));
  });

  router.post('/:id/schema/reload', adminOnly, async (req, res) => {
    res.json(await service.reloadSchema(idParamsSchema.parse(req.params).id));
  });

  router.delete('/:id', adminOnly, async (req, res) => {
    await service.deleteApp(idParamsSchema.parse(req.params).id);
    res.status(204).end();
  });

  // Contents ------------------------------------------------------------------------------------------------------

  router.get('/:id/contents', async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    res.json(await service.listContents(id, contentListQuerySchema.parse(req.query).lang));
  });

  router.post('/:id/contents', editorOnly, async (req, res) => {
    const { id } = idParamsSchema.parse(req.params);
    const created = await service.createContent(id, createContentSchema.parse(req.body), currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${id}/contents/${created.id}`).json(created);
  });

  router.get('/:id/contents/:contentId', async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    res.json(await service.getContent(id, contentId));
  });

  router.patch('/:id/contents/:contentId', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    res.json(await service.updateContent(id, contentId, updateContentSchema.parse(req.body), currentUser(req).email));
  });

  router.delete('/:id/contents/:contentId', editorOnly, async (req, res) => {
    const { id, contentId } = contentParamsSchema.parse(req.params);
    await service.deleteContent(id, contentId);
    res.status(204).end();
  });

  return router;
}
