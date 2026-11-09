# Quickstart: Language library MCP tools

Run Node only in Docker (see `CLAUDE.md` and `env.README.md`, "Local Postgres"):

```sh
cd "$CL_WORKSPACE/cl-cms-express-api" && docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app \
  node:22-bookworm-slim bash -c 'npm ci && npm run typecheck && npm run lint && npm run test:coverage'
```

`npm run test:db` needs its throwaway Postgres (see `env.README.md`).

## Try a tool from a scenario

All scenarios drive `cms.mcp.callTool` over the fully wired app:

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

## Add a tool to a feature

1. In the feature, `src/features/<feature>/mcp/<feature>.tools.ts`: `export function <feature>Tools(deps): ToolModule`
   returning `defineTool({ name: '<domain>_<verb>[_<noun>]', ... })` entries.
2. Export it from the feature's `index.ts`; add `mcp.register(<feature>Tools({ ... }))` in `buildCms`.
3. Add its entry to `docs/mcp-tools.md` and a scenario tagged `@tool:<name>` in a `*.mcp.feature` file
   (the contract scenario fails otherwise).

## Add an asset type to the library tools

One file in `src/features/library/mcp/asset-types/` implementing `AssetTypeAdapter` plus its schema; pass it in the
adapters list of `libraryTools`. No new tool.
