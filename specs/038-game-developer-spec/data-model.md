# Data model: Game developer spec

No database tables. One in-memory entity, built at start-up from files.

## Spec document

| Field | Type | Source | Rule |
|---|---|---|---|
| `id` | string | the catalogue in code | `^[a-z][a-z0-9-]{0,63}$`; equals the front matter's `id` |
| `title` | string | front matter `title` | non-empty, at most 200 characters |
| `version` | string | front matter `version` | `^\d+\.\d+$` (major.minor) |
| `updated` | string | front matter `updated` | ISO date `YYYY-MM-DD` |
| `markdown` | string | the whole file, UTF-8, front matter included | below half the MCP result limit |
| `bytes` | number | UTF-8 length of `markdown` | — |
| `etag` | string | not exposed; Express computes the ETag from the body | — |

Front matter (the first lines of the file, exactly this shape; other keys are an error):

```text
---
id: game-developer-spec
title: Curious Learning game developer specification
version: 2.0
updated: 2026-12-02
---
```

## Catalogue (code)

| id | file | first version |
|---|---|---|
| `game-developer-spec` | `docs/game-developer-spec/game-developer-spec.md` | 2.0 (follows v1.11 of the parent-app repo) |
| `asset-requirements` | `docs/game-developer-spec/asset-requirements.md` | 1.0 |

The first entry is the default document (the tool's answer without an `id`).

## Summary (what the index and the tool's `documents` list show)

`{ id, title, version, updated, bytes, url }`, `url` absolute: `<publicBase>/api/public/developer-spec/<id>`.

## Load failures (start-up)

| Case | Error message names |
|---|---|
| Folder missing | the folder |
| File missing | the file |
| No front matter, unknown key, missing key, bad version or date, id mismatch | the file and the problem |
