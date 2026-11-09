import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type Response } from 'express';
import { mcpContextOf } from './mcp.locals';
import type { McpRegistry } from './mcp.registry';
import { closeWhenDone, createMcpServer } from './mcp.server';

/** JSON-RPC error codes the endpoint answers itself (the SDK answers the rest). */
const INVALID_REQUEST = -32600;
const NOT_ALLOWED = -32000;

const rpcError = (res: Response, status: number, code: number, message: string): void => {
  res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });
};

/**
 * `POST /api/mcp`: the MCP Streamable HTTP transport, stateless. Every request gets its own server and transport
 * (no session id, nothing shared between requests) and answers with plain JSON, not an event stream. Mounted behind
 * the `token` guard, so `res.locals` already holds the caller's tool context.
 */
export function mcpRouter({ registry }: { registry: Pick<McpRegistry, 'listTools' | 'callTool'> }): Router {
  const router = Router();

  router.post('/', async (req, res) => {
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
