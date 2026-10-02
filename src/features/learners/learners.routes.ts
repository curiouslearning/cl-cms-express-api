import { Router } from 'express';
import type { LearnersService } from './learners.service';
import { createLearnerSchema, learnerIdParamsSchema } from './learners.validation';

export function createLearnersRouter(service: LearnersService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(service.list());
  });

  router.get('/:id', (req, res) => {
    const { id } = learnerIdParamsSchema.parse(req.params);
    res.json(service.get(id));
  });

  router.post('/', (req, res) => {
    const input = createLearnerSchema.parse(req.body);
    res.status(201).json(service.create(input));
  });

  router.delete('/:id', (req, res) => {
    const { id } = learnerIdParamsSchema.parse(req.params);
    service.remove(id);
    res.status(204).end();
  });

  return router;
}
