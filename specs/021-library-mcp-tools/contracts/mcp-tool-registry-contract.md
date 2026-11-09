# Contract: MCP tool registry (for CLT-128 to adopt as is)

**Jira**: CLT-155. Everything here is in-process TypeScript; there is **no wire protocol** in this ticket. CLT-128
maps it onto MCP `tools/list` and `tools/call`.

## Module

`src/features/mcp/` imports no other feature. Public exports of `index.ts`:

```ts
defineTool<I, O>(def: ToolDefinition<I, O>): RegisteredTool
createMcpRegistry(deps: { resolvePrincipal: PrincipalResolver; logger: Logger }): McpRegistry
type PrincipalResolver = (headers: RequestHeaders) => Promise<{ tokenId: string; permission: 'upload' | 'edit'; user: CurrentUser } | null>
interface McpRegistry {
  register(module: ToolModule): void;                       // throws on a duplicate or malformed name, or an unconvertible schema
  authenticate(headers: RequestHeaders): Promise<ToolContext | null>;   // null = refuse (missing/invalid/removed-owner token)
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

## For CLT-128

- Build the principal with `registry.authenticate(headers)` per request/session and call the registry with it; never
  cache a ctx across requests (the owner's role is re-read each time).
- Return `structuredContent` and a JSON text content; set MCP `isError` from `ToolError.isError`.
- Transport request bodies must allow about 7 MB (`library_set_audio`: 5 MB decoded as base64).
- Rate limiting for write tools is CLT-128's (D5).
