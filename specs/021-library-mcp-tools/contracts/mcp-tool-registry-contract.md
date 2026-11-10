# Contract: MCP tool registry and HTTP layer

**Jira**: CLT-155 (CLT-128 folded in). Part 1 is the in-process TypeScript registry every feature's tools plug into;
part 2 is the HTTP layer that maps it onto MCP `initialize`, `tools/list` and `tools/call`. Later feature tickets
(CLT-156, manifests, gameplay data, game library, review, publish request) change neither part: they add a `ToolModule`.

# Part 1. Registry

## Module

`src/features/mcp/` imports no other feature. Public exports of `index.ts`:

```ts
defineTool<I, O>(def: ToolDefinition<I, O>): RegisteredTool
createMcpRegistry(deps: { resolvePrincipal: PrincipalResolver; logger: Logger }): McpRegistry
createMcpServer(registry: McpRegistry, ctx: ToolContext): { server: Server; transport: StreamableHTTPServerTransport }  // part 2
type PrincipalResolver = (headers: RequestHeaders) => Promise<{ tokenId: string; permission: 'upload' | 'edit'; user: CurrentUser } | null>
interface McpRegistry {
  register(module: ToolModule): void;                       // throws on a duplicate or malformed name, or an unconvertible schema
  authenticate(headers: RequestHeaders, opts: { publicBase: string }): Promise<ToolContext | null>;   // null = refuse (missing/invalid/removed-owner token)
  listTools(ctx: ToolContext): ListedTool[];                // only what ctx may call
  callTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolResult>;
  tools(): readonly RegisteredTool[];                       // all, for the contract test and the catalogue
}
interface ListedTool { name; title; description; inputSchema: JSONSchema; outputSchema: JSONSchema; annotations }
type ToolResult = { isError?: false; structuredContent: unknown } | ToolError
```

`ToolModule`, `ToolDefinition`, `ToolContext`, `ToolError`: see `../data-model.md`.

## Rules

1. **Permission**: `read` = any principal; `upload` = permission `upload|edit`; `edit` = permission `edit` and role in
   `EDITOR_ROLES`. `listTools` filters by it; `callTool` re-checks and answers `FORBIDDEN` (the tool exists but is not
   allowed) or `NOT_FOUND` (no such tool). A token cannot probe for hidden tool names: for a tool the token may not
   call, `callTool` answers `FORBIDDEN` with the same message whether or not the name exists.
2. **Validation**: `inputSchema.safeParse(input)` first; a failure is `VALIDATION` with `details` = `[{ path, message }]`.
   Handlers see only parsed input.
3. **Errors**: `AppError.code` -> `VALIDATION | NOT_FOUND | CONFLICT | REFERENCED | FORBIDDEN`; anything else
   `INTERNAL` with a fixed message. Result is `{ isError: true, code, message, details? }`. `message` ends with a
   next-step hint. A thrown error never escapes `callTool`.
4. **Write log**: after any `requires: edit` call, one `info` line `mcp tool write` with `tool`, `tokenId`,
   `assetIds` (from `ctx.touched`), `ok`. Inputs are never logged.
5. **Names**: `^[a-z][a-z0-9_]{0,63}$`, `<domain>_<verb>[_<noun>]`, unique. Public API once released.
6. **JSON Schema**: `z.toJSONSchema(inputSchema, { io: 'input' })` and `{ io: 'output' }` at registration; computed once.
7. **Annotations**: `requires: read` tools set `readOnlyHint: true`; any other tool sets `readOnlyHint: false`; a
   delete sets `destructiveHint: true`; a tool that is safe to repeat sets `idempotentHint: true`.

# Part 2. HTTP layer (`src/features/mcp/`, mounted in `buildCms` at `/api/mcp`)

| Rule | Behaviour |
|---|---|
| Endpoint | `POST /api/mcp`, same process as the REST API; `Mount { path: '/api/mcp', access: 'token', jsonLimit: '8mb' }` |
| Transport | `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`, stateless, no SSE; one `Server` + transport per POST, closed on `res` `close` |
| SDK | `@modelcontextprotocol/sdk` pinned at `1.32.2`, low-level `Server`; `ListToolsRequestSchema` -> `registry.listTools(ctx)`; `CallToolRequestSchema` -> `registry.callTool(ctx, name, args)`; never `McpServer.registerTool`; capabilities `{ tools: { listChanged: false } }`, no resources |
| Auth guard (`Access` = `'token'`) | `registry.authenticate(req.headers, { publicBase })`; ctx in `res.locals`; refused = 401 standard envelope + `WWW-Authenticate: Bearer realm="cl-cms-mcp"`; bearer only (cookies refused); runs before the body parser |
| Order | no token -> 401; valid token + non-POST -> 405 `Allow: POST`; over 8 MB (valid token) -> 413 `PAYLOAD_TOO_LARGE`; array body -> 400 JSON-RPC -32600; bad `Accept` -> 406 (SDK); rate limited -> 429 |
| Rate limits | per instance, in memory, key = owner email lowercased: `MCP_RATE_MAX` (120 / 60 s) on every POST; `MCP_WRITE_RATE_MAX` (30 / 60 s) on `tools/call` of a non-`read` tool, after body parse and before the transport; `Retry-After` and `RateLimit-*`; the per-IP `/api` limiter still applies |
| Result | `structuredContent` plus one `text` part `JSON.stringify(structuredContent)`; `isError` from the ToolError; URLs inside are absolute (`ctx.publicBase`) |
| Config | `MCP_ENABLED` (false -> 404; default true outside production, required in production), `MCP_RATE_MAX`, `MCP_WRITE_RATE_MAX`; documented in `env.README.md` and `.env.example` |
| Docs | one `post` on `/api/mcp` in `docs/openapi.yaml` (200/202/400/401/405/406/413/429, bearer, opaque JSON-RPC body); tools only in `docs/mcp-tools.md` |

Never cache a ctx across requests (the owner's role is re-read each time). The HTTP layer imports no feature: it is built
in `buildCms` from the registry. Resources (CLT-131) will add a `resources` handler to `createMcpServer`; nothing here
blocks it.

# For later feature tickets

Add a `ToolModule` in your feature, register it in `buildCms`, add a catalogue entry and `@tool:` scenarios; see "Add a
tool module" in `docs/mcp-tools.md`. Do not touch the HTTP layer.
