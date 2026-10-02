import { Router } from 'express';

export interface HealthResponse {
  status: 'ok';
  uptime: number;
}

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const body: HealthResponse = { status: 'ok', uptime: process.uptime() };
    res.json(body);
  });

  return router;
}
