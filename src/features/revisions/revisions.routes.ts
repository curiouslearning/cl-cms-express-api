import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole, requireSession } from '@/shared/auth/auth';
import type { RevisionsService } from './revisions.service';
import { publishRequestSchema } from './revisions.validation';

/** Mounted at /api/revisions (signed-in). */
export function createRevisionsRouter(service: RevisionsService): Router {
  const router = Router();
  // Publishing to app users is a human decision: bearer (MCP) tokens get 403 here, before the role check (spec 032 AC14,
  // AC16; the spec 024 rule).
  const sessionOnly = requireSession();
  const editorOnly = requireRole(EDITOR_ROLES);

  router.post('/', sessionOnly, editorOnly, async (req, res) => {
    publishRequestSchema.parse(req.body ?? {});
    const revision = await service.publish(currentUser(req).email);
    // The created revision is the live one; there is no per-number route yet (CLT-220).
    res.status(201).location(`${req.baseUrl}/live`).json(revision);
  });

  router.get('/live', async (_req, res) => {
    res.json(await service.status());
  });

  return router;
}
