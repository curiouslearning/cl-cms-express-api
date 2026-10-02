import type { Router } from 'express';
import type { Db } from '@/shared/db/client';
import { createLearnersRepository } from './learners.repository';
import { createLearnersRouter } from './learners.routes';
import { createLearnersService } from './learners.service';

/** Composition root for the learners feature. */
export function learnersModule(db: Db): Router {
  const repository = createLearnersRepository(db);
  const service = createLearnersService({ repository });
  return createLearnersRouter(service);
}
