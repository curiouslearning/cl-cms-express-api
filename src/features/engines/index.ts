import type { Router } from 'express';
import type { EnginesRepository } from './engines.repository';
import { createEngineSlugsRouter, createEnginesRouter } from './engines.routes';
import { createEnginesService } from './engines.service';

export type { CoreRecord, EngineRecord, EnginesRepository } from './engines.repository';
export { createMockEnginesRepository } from './engines.repository.mock';
export type { Core, Engine, Orientation } from './engines.types';

export interface EnginesModule {
  engines: Router;
  engineSlugs: Router;
}

/** Composition root for the engines feature (engines, cores and slug reservations). */
export function enginesModule(repository: EnginesRepository): EnginesModule {
  const service = createEnginesService({ repository });
  return { engines: createEnginesRouter(service), engineSlugs: createEngineSlugsRouter(service) };
}
