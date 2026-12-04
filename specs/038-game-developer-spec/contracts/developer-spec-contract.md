# Contract: Game developer spec (REST + MCP)

## 1. `GET /api/public/developer-spec` (operationId `listDeveloperSpecDocuments`)

Public (`security: []`), any origin, `Cache-Control: no-cache`.

`200 application/json`:

```json
{
  "documents": [
    {
      "id": "game-developer-spec",
      "title": "Curious Learning game developer specification",
      "version": "2.0",
      "updated": "2026-12-02",
      "bytes": 61234,
      "url": "https://cms-api.example.org/api/public/developer-spec/game-developer-spec"
    },
    { "id": "asset-requirements", "...": "..." }
  ]
}
```

Order: the catalogue's (main spec first). `url` uses `PUBLIC_API_BASE`, else the request's origin.

## 2. `GET /api/public/developer-spec/{id}` (operationId `getDeveloperSpecDocument`)

Public, any origin, `Cache-Control: no-cache`.

- `200 text/markdown; charset=utf-8`, `Content-Disposition: inline`, `ETag`: the document's Markdown, front matter
  included. A matching `If-None-Match` answers `304`.
- `400` (`VALIDATION`): `id` not `^[a-z][a-z0-9-]{0,63}$`.
- `404` (`NOT_FOUND`): no document with this id.

Errors use the API's usual JSON error body.

## 3. MCP tool `developer_spec_get`

- **Requires**: `read` · **Annotations**: readOnly=true, destructive=false, idempotent=true
- Input: `{ id?: string }` (same pattern as REST; strict object, other keys are `VALIDATION`). Without `id`: the main
  spec.
- Output:

```json
{
  "id": "game-developer-spec",
  "title": "…",
  "version": "2.0",
  "updated": "2026-12-02",
  "url": "https://…/api/public/developer-spec/game-developer-spec",
  "markdown": "---\nid: game-developer-spec\n…",
  "documents": [{ "id": "…", "title": "…", "version": "…", "updated": "…", "bytes": 0, "url": "…" }]
}
```

- Unknown id: `NOT_FOUND`, the message lists the valid ids. Malformed id: `VALIDATION`.
- No write, nothing logged as a write. The text is Curious Learning's own reviewed text (not `TYPED_TEXT`).

## 4. Not in this contract

Editing, drafts, publishing versions, an MCP resource, HTML rendering, a start-at-level launch parameter (CLT-137).
