import { Router, type RequestHandler } from 'express';
import { createHealthService, type HealthServiceDeps } from './health.service';

export type { HealthResponse } from './health.service';

/** Mounted at /health (public): `/` and `/live` = liveness, `/ready` = readiness. */
export function createHealthRouter(deps: HealthServiceDeps): Router {
  const service = createHealthService(deps);
  const router = Router();

  const live: RequestHandler = (_req, res) => {
    res.json(service.live());
  };
  router.get('/', live);
  router.get('/live', live);

  router.get('/ready', async (_req, res) => {
    const readiness = await service.ready();
    res.status(readiness.status === 'ready' ? 200 : 503).json(readiness);
  });

  return router;
}
