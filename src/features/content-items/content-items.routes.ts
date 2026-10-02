import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { ContentItemsService } from './content-items.service';
import {
  contentItemFilterSchema,
  contentItemIdParamsSchema,
  demotionQuerySchema,
  updateContentItemSchema,
} from './content-items.validation';

/** Mounted at /api/content-items. */
export function createContentItemsRouter(service: ContentItemsService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.get('/', async (req, res) => {
    res.json(await service.list(contentItemFilterSchema.parse(req.query)));
  });

  // Superseded development versions: GET previews, DELETE removes them.
  router.get('/superseded', async (_req, res) => {
    res.json(await service.findSuperseded());
  });

  router.delete('/superseded', editorOnly, async (_req, res) => {
    await service.removeSuperseded();
    res.status(204).end();
  });

  router.get('/:id', async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.get(id));
  });

  router.get('/:id/icon', async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    const icon = await service.icon(id);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.type(icon.contentType).send(Buffer.from(icon.bytes));
  });

  router.patch('/:id', editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.update(id, updateContentItemSchema.parse(req.body)));
  });

  router.post('/:id/promotion', editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    res.json(await service.promote(id, currentUser(req).email));
  });

  // ?dryRun=true previews the cascade without changing anything.
  router.post('/:id/demotion', editorOnly, async (req, res) => {
    const { id } = contentItemIdParamsSchema.parse(req.params);
    const { dryRun } = demotionQuerySchema.parse(req.query);
    res.json(await service.demote(id, { dryRun, by: currentUser(req).email }));
  });

  return router;
}
