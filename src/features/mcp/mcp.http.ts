import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { TooManyRequestsError } from '@/shared/http/errors';
import type { Logger } from '@/shared/http/logging';
import { createRateLimiter } from '@/shared/http/rate-limit';
import type { McpConfig } from './mcp.config';
import { mcpContextOf } from './mcp.locals';
import type { McpRegistry } from './mcp.registry';
import { closeWhenDone, createMcpServer } from './mcp.server';

/** JSON-RPC error codes the endpoint answers itself (the SDK answers the rest). */
const INVALID_REQUEST = -32600;
const NOT_ALLOWED = -32000;

const rpcError = (res: Response, status: number, code: number, message: string): void => {
  res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });
};

const WINDOW_MS = 60_000;

/**
 * The rate-limit key: the token owner's email, lowercased, from the context the token guard left in `res.locals`
 * (a limiter's `key` only gets `req`, hence `req.res?.locals`). It throws when the guard has not run: that is a
 * wiring mistake (the guard must come before the limiters), and failing loudly beats counting everyone as one.
 */
const ownerKeyOf = (req: Request): string => {
  const ctx = mcpContextOf(req.res);
  if (!ctx) throw new Error('MCP rate limit reached before the token guard: the guard must run first');
  return ctx.ownerKey;
};

/** The tool a `tools/call` body names, or undefined for any other request. */
const calledTool = (body: unknown): string | undefined => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  const { method, params } = body as { method?: unknown; params?: unknown };
  if (method !== 'tools/call' || typeof params !== 'object' || params === null) return undefined;
  const { name } = params as { name?: unknown };
  return typeof name === 'string' ? name : undefined;
};

/** Logs which token was refused, then lets the 429 through to the error handler. */
const logged = (limiter: RequestHandler, bucket: 'requests' | 'writes', logger: Logger): RequestHandler => (req, res, next) => {
  try {
    limiter(req, res, next);
  } catch (error: unknown) {
    if (error instanceof TooManyRequestsError) logger.warn('mcp rate limited', { bucket, tokenId: mcpContextOf(req.res)?.tokenId });
    throw error;
  }
};

const limiterClock = (config: Pick<McpConfig, 'now'>): { now?: () => number } => (config.now ? { now: config.now } : {});

/**
 * The per-owner request bucket (`MCP_RATE_MAX`, every POST; other methods are not counted). It only needs the context the token guard left in
 * `res.locals`, so `buildCms` mounts it right after the guard and before the 8 MB body parser: a throttled owner is
 * refused without a byte of the body being read.
 */
export function mcpRequestLimiter({ config, logger }: { config: Pick<McpConfig, 'rateMax' | 'now'>; logger: Logger }): RequestHandler {
  const limiter = logged(createRateLimiter({ max: config.rateMax, windowMs: WINDOW_MS, key: ownerKeyOf, ...limiterClock(config) }), 'requests', logger);
  // Only a POST can be an MCP request: a GET, DELETE or OPTIONS is answered 405 and must not use up the owner's allowance.
  return (req, res, next) => {
    if (req.method !== 'POST') {
      next();
      return;
    }
    limiter(req, res, next);
  };
}

/**
 * `POST /api/mcp`: the MCP Streamable HTTP transport, stateless. Every request gets its own server and transport
 * (no session id, nothing shared between requests) and answers with plain JSON, not an event stream. Mounted behind
 * the `token` guard, so `res.locals` already holds the caller's tool context.
 */
export function mcpRouter({
  registry,
  config,
  logger,
}: {
  registry: Pick<McpRegistry, 'listTools' | 'callTool' | 'tools'>;
  config: Pick<McpConfig, 'writeRateMax' | 'now'>;
  logger: Logger;
}): Router {
  const router = Router();
  // Per instance, per owner (two tokens of one owner share both buckets). The per-IP /api limiter still applies. The
  // request bucket is `mcpRequestLimiter`, mounted before the body parser; this one needs the parsed body.
  const writes = logged(createRateLimiter({ max: config.writeRateMax, windowMs: WINDOW_MS, key: ownerKeyOf, ...limiterClock(config) }), 'writes', logger);
  // Runs after the body is parsed: only a `tools/call` of a tool that is not read-only is charged to the write bucket.
  // A name no tool has is charged too, so guessing names cannot probe for free.
  const writeBucket: RequestHandler = (req, res, next) => {
    const name = calledTool(req.body);
    if (name === undefined) {
      next();
      return;
    }
    const tool = registry.tools().find((t) => t.name === name);
    if (tool?.requires === 'read') {
      next();
      return;
    }
    writes(req, res, next);
  };

  router.post('/', writeBucket, async (req, res) => {
    // Batches are not supported: every call is charged and logged on its own, so a batch could hide a hundred.
    if (Array.isArray(req.body)) {
      rpcError(res, 400, INVALID_REQUEST, 'JSON-RPC batch requests are not supported; send one request per call');
      return;
    }
    const ctx = mcpContextOf(res);
    if (!ctx) throw new Error('mcpRouter must be mounted behind the token guard');
    const server = createMcpServer(registry, ctx);
    // No `sessionIdGenerator`: that is the SDK's stateless mode (no session id, no session checks).
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    closeWhenDone(res, transport, server);
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // No server-initiated stream and no session to end: GET and DELETE are not allowed.
  router.all('/', (_req, res) => {
    res.setHeader('Allow', 'POST');
    rpcError(res, 405, NOT_ALLOWED, 'Method not allowed: POST JSON-RPC requests to this endpoint');
  });

  return router;
}
