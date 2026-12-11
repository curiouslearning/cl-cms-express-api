# Contract: the parent-app-contract document

Served unchanged by the developer spec routes (DEVSPEC 30):

- `GET /api/public/developer-spec` → `documents` lists `game-developer-spec`, `asset-requirements`,
  `parent-app-contract` in that order.
- `GET /api/public/developer-spec/parent-app-contract` → `text/markdown; charset=utf-8`, the file's bytes, ETag/304,
  `Cache-Control: no-cache`, any origin.
- MCP `developer_spec_get` `{ "id": "parent-app-contract" }` → the document, its version and URL.

Embedded samples: a line `<!-- sample: static/... -->` followed by a ```json fenced block whose parsed value equals the
committed sample at that path.
