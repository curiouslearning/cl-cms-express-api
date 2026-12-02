# Quickstart: check the game developer spec end to end

Prerequisites: Node 22, `npm ci`, `DATA_SOURCE=mock` (no database needed).

## Targeted tests (fast mode)

```bash
npx jest src/features/developer-spec src/shared/http/__tests__/contract src/features/mcp/__tests__/mcp.contract src/features/__tests__/architecture
```

Expected: all pass. The service scenarios load the real documents; the contract tests see the two operations and the
tool's catalogue entry.

## By hand

```bash
DATA_SOURCE=mock npm run dev
curl -s http://localhost:5713/api/public/developer-spec | jq
curl -si http://localhost:5713/api/public/developer-spec/game-developer-spec | head -20
```

Expected: the index lists `game-developer-spec` (2.0) and `asset-requirements` (1.0) with absolute URLs; the document
answers `200 text/markdown; charset=utf-8`, `Cache-Control: no-cache` and an `ETag`, with no cookie or token.

MCP (with a token from the web app's MCP tokens page):

```bash
curl -s http://localhost:5713/api/mcp -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"developer_spec_get","arguments":{}}}' | jq '.result.structuredContent | {id, version, url}'
```

## Fail fast

Rename `docs/game-developer-spec/asset-requirements.md` and start the API: it stops with an error naming the file.
