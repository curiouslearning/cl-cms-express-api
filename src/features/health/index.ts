import type { Router } from 'express';
import { createHealthRouter } from './health.routes';
import type { HealthServiceDeps } from './health.service';

export type { HealthResponse, Readiness } from './health.service';
export type { HealthServiceDeps } from './health.service';

/** Composition root for the health feature: liveness, readiness and the `/health` alias. */
export function healthModule(deps: HealthServiceDeps): Router {
  return createHealthRouter(deps);
}
