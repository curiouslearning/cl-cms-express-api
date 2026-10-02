import { Router } from 'express';
import { ADMIN_ROLES, currentUser, requireRole } from '@/shared/auth/auth';
import type { UsersService } from './users.service';
import { createUserSchema, updateUserSchema, userEmailParamsSchema } from './users.validation';

/** Mounted at /api/users. User management is admin-only. */
export function createUsersRouter(service: UsersService): Router {
  const router = Router();
  router.use(requireRole(ADMIN_ROLES));

  router.get('/', async (_req, res) => {
    res.json(await service.list());
  });

  router.get('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    res.json(await service.get(email));
  });

  router.post('/', async (req, res) => {
    const created = await service.create(createUserSchema.parse(req.body), currentUser(req).email);
    res.status(201).location(`${req.baseUrl}/${encodeURIComponent(created.email)}`).json(created);
  });

  router.patch('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    res.json(await service.update(email, updateUserSchema.parse(req.body), currentUser(req).email));
  });

  router.delete('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    await service.remove(email, currentUser(req).email);
    res.status(204).end();
  });

  return router;
}

/** Mounted at /api/me. */
export function createMeRouter(service: UsersService): Router {
  const router = Router();
  router.get('/', (req, res) => {
    res.json(service.me(currentUser(req)));
  });
  return router;
}
