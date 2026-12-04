import type { Router } from 'express';
import { createCoreSlugsRouter, createEngineSlugsRouter, createEnginesRouter } from './engines.routes';
import { createEnginesService, type EnginesServiceDeps } from './engines.service';

export type { EnginesServiceDeps } from './engines.service';
export { enginesTools } from './mcp/engines.tools';

export type { CoreRecord, EngineRecord, EnginesRepository } from './engines.repository';
export { createMockEnginesRepository } from './engines.repository.mock';
export { createPostgresEnginesRepository, seedEngines } from './engines.repository.postgres';
export { coresTable, coreSlugsTable, enginesTable, engineSlugsTable } from './engines.schema';
export type { Core, Engine, EngineGameplaySchema, GameplaySchemaOf, Orientation } from './engines.types';
/** The strict slug rule of engines and books, for features that take one as a parameter (CLT-132). */
export { contentSlugSchema } from './engines.validation';

export interface EnginesModule {
  engines: Router;
  engineSlugs: Router;
  coreSlugs: Router;
}

/** Composition root for the engines feature (engines, cores and slug reservations). */
export function enginesModule(deps: EnginesServiceDeps): EnginesModule {
  const service = createEnginesService(deps);
  return {
    engines: createEnginesRouter(service),
    engineSlugs: createEngineSlugsRouter(service),
    coreSlugs: createCoreSlugsRouter(service),
  };
}
