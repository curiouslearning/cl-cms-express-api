# Quickstart: MCP server core + language library MCP tools

Run Node only in Docker (see `CLAUDE.md` and `env.README.md`, "Local Postgres"):

```sh
cd "$CL_WORKSPACE/cl-cms-express-api" && docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app \
  node:22-bookworm-slim bash -c 'npm ci && npm run typecheck && npm run lint && npm run test:coverage'
```

`npm run test:db` needs its throwaway Postgres (see `env.README.md`).

## Connect a client to a local API

Start the API (mock data), mint an `edit` token on the "MCP & developer tools" page (`/tokens`) or through `POST /api/mcp-tokens`, then:

```sh
curl -s http://localhost:8080/api/mcp \
  -H 'Authorization: Bearer crmcp_...' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Claude Code: `claude mcp add --transport http cl-cms http://localhost:8080/api/mcp --header "Authorization: Bearer crmcp_..."`.
A missing token gives 401 with `WWW-Authenticate: Bearer realm="cl-cms-mcp"`; `GET` with a token gives 405.
`MCP_ENABLED=false` turns the endpoint off (404). Manual check: ask the client for a dry-run upsert, read the plan,
then apply it with `dryRun: false`.

## Try a tool from a scenario

Registry-level scenarios drive `cms.mcp.callTool` over the fully wired app; HTTP scenarios use `supertest` on `/api/mcp`:

```gherkin
Given an "edit" MCP token owned by a "user"
When I call the tool "library_upsert_assets" with
  """
  { "language": "sw", "type": "word", "items": [ { "text": "kitabu", "segments": ["k","i","t","a","b","u"] } ] }
  """
Then the result is not an error
And the result "created" has 1 item and "planHash" is present
```

Dry run is the default: nothing is written until `"dryRun": false`.

## Add a tool module to a feature (full guide: `docs/mcp-tools.md`, "Add a tool module")

1. In the feature, `src/features/<feature>/mcp/<feature>.tools.ts`: `export function <feature>Tools(deps): ToolModule`
   returning `defineTool({ name: '<domain>_<verb>[_<noun>]', ... })` entries.
2. Export it from the feature's `index.ts`; add `mcp.register(<feature>Tools({ ... }))` in `buildCms`.
3. Add its entry to `docs/mcp-tools.md` and a scenario tagged `@tool:<name>` in a `*.mcp.feature` file
   (the contract scenario fails otherwise).

## Add an asset type to the library tools

One file in `src/features/library/mcp/asset-types/` implementing `AssetTypeAdapter` plus its schema; pass it in the
adapters list of `libraryTools`. No new tool.
