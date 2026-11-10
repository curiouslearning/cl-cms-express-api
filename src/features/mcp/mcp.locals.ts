import type { Response } from 'express';
import type { ToolContext } from './mcp.registry';

const KEY = 'mcpContext';

/** The `res.locals` slot the token guard fills with the caller's tool context. */
export const setMcpContext = (res: Pick<Response, 'locals'>, ctx: ToolContext): void => {
  res.locals[KEY] = ctx;
};

/** The tool context the token guard stored for this request, or undefined before (or without) the guard. */
export const mcpContextOf = (res: Pick<Response, 'locals'> | undefined): ToolContext | undefined =>
  res?.locals[KEY] as ToolContext | undefined;
