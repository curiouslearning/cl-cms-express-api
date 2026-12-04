# Research: Game developer spec

## R1. Where the documents live and how the server reads them

- **Decision**: `docs/game-developer-spec/*.md`, read with `node:fs` from a cwd-relative folder at start-up (in
  `buildCms`), copied into the runtime image by the `Dockerfile`.
- **Rationale**: the stakeholders want versioned Markdown in the CMS repo. `drizzle/` is already read the same way in
  production (cwd `/app`). Reading once keeps every request in memory and makes a broken document a start-up failure.
- **Alternatives**: a Vite `?raw` import (bundles the text, but Jest needs a transform and the docs folder stops being
  plain files the build doesn't touch); database rows with a draft/publish flow (the ticket's mock-up, dropped by the
  stakeholder answers); fetching from GitHub at run time (a network dependency and a private repo).

## R2. Versioning

- **Decision**: each document starts with a small YAML-style front matter block (`id`, `title`, `version`, `updated`);
  the loader parses those four keys with a strict regex and Zod (`version` `^\d+\.\d+$`, `updated` an ISO date), and
  each document ends with a changelog. Git history is the full history.
- **Rationale**: an AI reader and a person see the version in the text itself; the index can list it without a second
  source of truth.
- **Alternatives**: version in `package.json` or a constant in code (drifts from the text); a YAML library (a new
  dependency for four keys).

## R3. MCP tool vs resource

- **Decision**: one read tool, `developer_spec_get` (`requires: read`), input `{ id? }`.
- **Rationale**: the CMS's MCP server declares only the tools capability (`mcp.server.ts`); the Claude connector and
  generic clients call tools; the stakeholders said the MCP may just point to the public page. Changing the server's
  capabilities would touch shared code that parallel sessions also register into (keep `src/features/mcp/` additive).
- **Alternatives**: an MCP resource `cms://spec/game-developer` (a follow-up on top of the same loader); returning only
  the URL (forces another fetch the client may not be able to make).

## R4. Public route shape

- **Decision**: `GET /api/public/developer-spec` → `{ documents: [summary] }`; `GET /api/public/developer-spec/{id}` →
  `text/markdown; charset=utf-8`, `Content-Disposition: inline`, Express's ETag, `Cache-Control: no-cache` (mount
  `cacheControl`), any origin (mount `anyOrigin`).
- **Rationale**: matches the other public reads under `/api/public/`; `no-cache` + ETag shows a new version right after
  a deploy while letting clients revalidate cheaply; browsers display `text/*` inline.
- **Alternatives**: `text/plain` (loses the type AI tools use to pick a parser); HTML rendering (needs a Markdown
  library and sanitising; belongs to the web app).

## R5. Document ids

- **Decision**: a fixed catalogue in code: `game-developer-spec` → `game-developer-spec.md`, `asset-requirements` →
  `asset-requirements.md`. The `:id` parameter is validated as `^[a-z][a-z0-9-]{0,63}$`; anything else is 400, an
  unknown well-formed id is 404.
- **Rationale**: no file name from a request ever reaches the file system; adding a document is one line plus a file.

## R6. Size limit

- **Decision**: a service scenario checks each document is below `DEFAULT_MAX_RESULT_BYTES` divided by two (the tool
  result carries the text twice: structured content and its JSON text, as `docs/mcp-tools.md` notes).
- **Rationale**: a document the tool would have to cut is a documentation bug, caught in tests.

## R7. Content sources

- **Decision**: the main spec is rebuilt from `third-party-game-spec.md` v1.11 (structure and external-team framing),
  `standalone-game-spec.md` (per-child saved state `cr_child_id` §2i, standalone build target §5d, build requirements)
  and `standalone-game-spec-data.md` (the `cr_event` contract and its BigQuery notes), read from
  `tinsleygalyean/Curious-Learning-Deploy` at `0130c5a`; the upload, slug, publish, language-app, pack, requirements and
  MCP facts come from this repository's code and specs 026–037 (checked against the code). Anything about the parent
  app's handling of Manifest v2 that this repository does not show is marked "to confirm".

## R8. Definition of done

- **Decision**: the spec's own "Maintaining this spec" section states the rule; `docs/mcp-tools.md` and `README.md`
  point to it. `CLAUDE.md` and the constitution are not edited (the ticket asks for the team's agreement; fast-mode
  instructions forbid editing them) — proposing the line for them is a follow-up for George/Miguel.
