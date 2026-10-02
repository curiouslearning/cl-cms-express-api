import { z } from 'zod';
import { TOKEN_PERMISSIONS } from './mcp-tokens.types';

export const mcpTokenIdParamsSchema = z.object({ id: z.uuid() });

export const listMcpTokensQuerySchema = z.object({
  scope: z.enum(['mine', 'all']).default('mine'),
});

export const createMcpTokenSchema = z.object({
  name: z.string().trim().min(1, 'Token name is required').max(100),
  permission: z.enum(TOKEN_PERMISSIONS),
});

export type CreateMcpTokenInput = z.infer<typeof createMcpTokenSchema>;
