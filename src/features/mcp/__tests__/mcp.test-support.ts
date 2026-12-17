import { z, type ZodType } from 'zod';
import type { CurrentUser, Role } from '@/shared/auth/auth';
import { createLogger, type Logger } from '@/shared/http/logging';
import {
  defineTool,
  type RegisteredTool,
  type Requires,
  type TokenPermission,
  type ToolAnnotations,
  type ToolContext,
} from '../index';

/** Builds a tool context as the HTTP layer would for a token of `permission` owned by someone of `role`. */
export function makeContext(permission: TokenPermission, role: Role, overrides: Partial<ToolContext> = {}): ToolContext {
  const user: CurrentUser = { id: 'c2000000-0000-4000-8000-000000000001', email: `${role}@example.org`, role, credential: 'bearer' };
  return {
    user,
    role,
    ownerRole: role,
    tokenId: 'token-1',
    permission,
    publicBase: 'https://api.example.org',
    ownerKey: user.email,
    touched: () => undefined,
    ...overrides,
  };
}

export const READ_ANNOTATIONS: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
export const WRITE_ANNOTATIONS: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };

/** A tool over `{ text: string }` that echoes it, with annotations that fit `requires`. */
export function makeTool(
  name: string,
  requires: Requires,
  extra: {
    annotations?: ToolAnnotations;
    inputSchema?: ZodType;
    outputSchema?: ZodType;
    handler?: (ctx: ToolContext, input: unknown) => Promise<unknown>;
  } = {},
): RegisteredTool {
  return defineTool<unknown, unknown>({
    name,
    title: name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    description: `Test tool ${name}`,
    inputSchema: extra.inputSchema ?? z.object({ text: z.string().optional() }).strict(),
    outputSchema: extra.outputSchema ?? z.object({ echoed: z.unknown() }),
    annotations: extra.annotations ?? (requires === 'read' ? READ_ANNOTATIONS : WRITE_ANNOTATIONS),
    requires,
    handler: extra.handler ?? ((_ctx, input) => Promise.resolve({ echoed: input })),
  });
}

/** A logger that keeps its lines for assertions. */
export function capturingLogger(): { logger: Logger; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: 'debug',
    write: (line) => {
      lines.push(JSON.parse(line) as Record<string, unknown>);
    },
  });
  return { logger, lines };
}
