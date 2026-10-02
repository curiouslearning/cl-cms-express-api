import { Router } from 'express';
import { currentUser } from '@/shared/auth/auth';
import type { McpTokensService } from './mcp-tokens.service';
import {
  createMcpTokenSchema,
  listMcpTokensQuerySchema,
  mcpTokenIdParamsSchema,
} from './mcp-tokens.validation';

/** Mounted at /api/mcp-tokens. Everyone manages their own tokens; admins see and revoke all. */
export function createMcpTokensRouter(service: McpTokensService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { scope } = listMcpTokensQuerySchema.parse(req.query);
    res.json(await service.list(currentUser(req), scope));
  });

  router.post('/', async (req, res) => {
    const created = await service.create(currentUser(req), createMcpTokenSchema.parse(req.body));
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).location(`${req.baseUrl}/${created.id}`).json(created);
  });

  router.delete('/:id', async (req, res) => {
    const { id } = mcpTokenIdParamsSchema.parse(req.params);
    await service.remove(currentUser(req), id);
    res.status(204).end();
  });

  return router;
}
