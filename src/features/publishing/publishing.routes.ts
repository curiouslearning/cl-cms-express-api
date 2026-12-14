import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import type { PublishingService } from './publishing.service';
import { rebuildRequestSchema } from './publishing.validation';

/** Mounted at /api/publishing. */
export function createPublishingRouter(service: PublishingService): Router {
  const router = Router();
  const editorOnly = requireRole(EDITOR_ROLES);
  // Releasing to devices is a human decision: bearer (MCP) tokens get 403 here (spec 024, CLT-182), rebuild requests
  // included (spec 083).
  const sessionOnly = requireSession();

  router.get('/', async (_req, res) => {
    res.json(await service.status());
  });

  router.get('/changes', async (_req, res) => {
    res.json(await service.changes());
  });

  // Work can outlive any HTTP timeout: answer 202 and let clients poll the delivery status.
  router.post('/rebuild-requests', sessionOnly, editorOnly, async (req, res) => {
    const input = rebuildRequestSchema.parse(req.body ?? {});
    const state = await service.requestRebuild(input, currentUser(req).email);
    res.status(202).location(req.baseUrl).json(state);
  });

  router.post('/publish-requests', sessionOnly, editorOnly, async (req, res) => {
    const state = await service.requestPublish(currentUser(req).email);
    res.status(202).location(req.baseUrl).json(state);
  });

  return router;
}
