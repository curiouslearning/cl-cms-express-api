/* eslint-disable @typescript-eslint/no-deprecated -- the low-level `Server` is the documented choice here (see createMcpServer) */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { McpRegistry, ToolContext } from './mcp.registry';

export const MCP_SERVER_INFO = { name: 'cl-cms', version: '1.0.0' } as const;

/**
 * One MCP server for one request (stateless): the caller's context is closed over, so listing and calling answer
 * for exactly that token. The low-level `Server` is used, not `McpServer.registerTool`: the registry already
 * validates input with its Zod schemas and maps every failure to a `ToolError`, and `registerTool` would replace
 * both with its own.
 */
export function createMcpServer(registry: Pick<McpRegistry, 'listTools' | 'callTool'>, ctx: ToolContext): Server {
  const server = new Server(MCP_SERVER_INFO, { capabilities: { tools: { listChanged: false } } });

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: registry.listTools(ctx).map(({ name, title, description, inputSchema, outputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema: inputSchema as { type: 'object' },
      outputSchema: outputSchema as { type: 'object' },
      annotations: { title, ...annotations },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await registry.callTool(ctx, request.params.name, request.params.arguments ?? {});
    if (result.isError === true) {
      // No structuredContent on an error: a client checks it against the tool's output schema.
      const { code, message, details } = result;
      const body = details === undefined ? { code, message } : { code, message, details };
      return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(body) }] };
    }
    const structuredContent = result.structuredContent as Record<string, unknown>;
    return { content: [{ type: 'text' as const, text: JSON.stringify(structuredContent) }], structuredContent };
  });

  return server;
}

/** Closes the server and its transport when the HTTP response ends or the client goes away. */
export function closeWhenDone(
  res: { on: (event: 'close', listener: () => void) => unknown },
  ...closeables: { close: () => Promise<void> }[]
): void {
  res.on('close', () => {
    for (const closeable of closeables) void closeable.close().catch(() => undefined);
  });
}
