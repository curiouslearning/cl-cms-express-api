import { Router } from 'express';
import { currentUser, EDITOR_ROLES, requireRole } from '@/shared/auth/auth';
import type { PublishingService } from './publishing.service';
import { jobIdParamsSchema, startJobSchema } from './publishing.validation';

/** Mounted at /api/publishing. */
export function createPublishingRouter(service: PublishingService): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await service.status());
  });

  router.get('/changes', async (_req, res) => {
    res.json(await service.changes());
  });

  // Jobs can outlive any HTTP timeout: answer 202 and let clients poll the job.
  router.post('/jobs', requireRole(EDITOR_ROLES), async (req, res) => {
    const job = await service.startJob(startJobSchema.parse(req.body), currentUser(req).email);
    res.status(202).location(`${req.baseUrl}/jobs/${job.id}`).json(job);
  });

  router.get('/jobs/:id', async (req, res) => {
    const { id } = jobIdParamsSchema.parse(req.params);
    res.json(await service.getJob(id));
  });

  return router;
}
