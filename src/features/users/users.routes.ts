import { Router } from 'express';
import { ADMIN_ROLES, currentUser, requireRole } from '@/shared/auth/auth';
import type { UsersService } from './users.service';
import { createUserSchema, listUsersQuerySchema, updateUserSchema, userEmailParamsSchema } from './users.validation';

/** Mounted at /api/users. User management is admin-only; removing a user deactivates them (spec 037-user-ids). */
export function createUsersRouter(service: UsersService): Router {
  const router = Router();
  router.use(requireRole(ADMIN_ROLES));

  router.get('/', async (req, res) => {
    const { status } = listUsersQuerySchema.parse(req.query);
    res.json(await service.list(status));
  });

  router.get('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    res.json(await service.get(email));
  });

  router.post('/', async (req, res) => {
    const created = await service.create(createUserSchema.parse(req.body), currentUser(req));
    res.status(201).location(`${req.baseUrl}/${encodeURIComponent(created.email)}`).json(created);
  });

  router.patch('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    res.json(await service.update(email, updateUserSchema.parse(req.body), currentUser(req)));
  });

  router.delete('/:email', async (req, res) => {
    const { email } = userEmailParamsSchema.parse(req.params);
    await service.remove(email, currentUser(req));
    res.status(204).end();
  });

  return router;
}
