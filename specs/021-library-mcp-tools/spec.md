# Feature Specification: MCP server core + language library MCP tools

**Feature Branch**: `021-library-mcp-tools`

**Created**: 2026-11-09

**Status**: Draft

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155)

**Input**: CLT-155 "[CMS] F22 · MCP server core + language library MCP tools (CRUD, upsert with dry run, audio)", epic
CLT-154. **Scope revised 2026-11-09**: CLT-128 (MCP server) is closed and its core folds into this ticket, so CLT-155 is
the initial MCP implementation, the structure later feature tools plug into, and the first tool module (library +
`languages_list`). Per-feature tools for other features get their own tickets (manifests, gameplay data, game library,
review, publish request; CLT-156 for languages), all blocked by CLT-155. Builds on `specs/019-language-library` (CLT-121,
Done) and `src/features/mcp-tokens` (token strategy, permissions `upload` / `edit`). Relates to CLT-131 (adds a
resources handler later). Decisions D1-D8 were taken before the first spec; D9-D15 and A1-A3 came with the scope change
(D1 and D5 are replaced); see Clarifications and [research.md](research.md).

## Overview

An AI client (Claude over MCP) must be able to do everything an editor can do in the Language library page: list,
read, create, update and delete letters (graphemes), phonemes, words, syllables and sentences, attach audio and
images, and bulk-import a whole word list with a dry run first. The same ticket fixes how feature tools are organised
so every later feature adds tools the same way: a tool module lives with its feature, one `ToolDefinition` shape, one
registry in `src/features/mcp/` that imports no feature, registered from `buildCms` like a router.

This ticket also builds the MCP server itself (D1, replaced): the registry (types, registration, permission-filtered
`tools/list`, `callTool` with validation, error mapping and write logging, a context builder from a resolved MCP token)
**and** its HTTP layer: a stateless Streamable HTTP endpoint at `POST /api/mcp` in the same API process (D9, D10), a
bearer-token access guard (D11), per-token rate limits (D12) and the `@modelcontextprotocol/sdk` wiring through the
low-level `Server` (D13, D14). The registry contract stays the seam: the HTTP layer only calls `authenticate`,
`listTools` and `callTool`. Registry-level tests drive tools through `callTool`; the HTTP scenarios run over `supertest`.
Resources (CLT-131) are not implemented; the server declares no resources capability.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI client reads the library (Priority: P1)

An AI client with any valid token (`upload` or `edit`) lists a language's assets of a type with the same filters and
caps as the REST list, reads one asset in full (by `id` or by registry `key`), sees where it is used, reads the
per-type counts, and reads snapshots.

**Why this priority**: every write starts with a read; contributors' tokens get nothing else.

**Independent Test**: seed a language, call each read tool through `callTool` as an `upload` token; results equal the
REST responses for the same inputs.

**Acceptance Scenarios**:

1. **Given** a language with 3 graphemes, 2 phonemes and 5 words, **When** `library_get_summary` is called, **Then**
   the counts per type and the latest snapshot id equal `GET /api/library/summary`.
2. **Given** 120 words, **When** `library_list_assets` is called with `type=word, limit=50, offset=100`, **Then** 20
   items and `total` 120 come back; `limit` above 200 is a VALIDATION error naming the cap.
3. **Given** the word `sw.word.kitabu`, **When** `library_get_asset` is called with `key: "sw.word.kitabu"` or with
   its `id`, **Then** the same detail comes back; with neither or both, VALIDATION; with an unknown one, NOT_FOUND.
4. **Given** a word used by an app content, **When** `library_get_asset_usages` is called, **Then** the usages equal
   the REST ones.
5. **Given** a snapshot exists, **When** `library_get_snapshot` is called with `latest: true` and `language`, **Then**
   the newest snapshot comes back; for an `upload` token `createdBy` is `null` (it is an email, personal data).
6. **When** `languages_list` is called, **Then** the languages come back (read tool of the `languages` module).

---

### User Story 2 - An AI client edits text assets (Priority: P1)

An `edit` token creates, updates and deletes assets of any of the five types through generic tools that take a `type`
discriminator, and adds, changes and removes the sounds of a grapheme.

**Why this priority**: the core of "do everything an editor can do".

**Independent Test**: through `callTool` with an `edit` token create a phoneme, a grapheme with a sound, a word
over that sound, a syllable and a sentence; update and delete them; each outcome equals the REST outcome.

**Acceptance Scenarios**:

1. **Given** an `edit` token, **When** `library_create_asset` is called with `type: "word"`, `language`, `text` and
   `segments`, **Then** the word exists with a registry key, exactly as `POST /api/words` would create it.
2. **Given** a word whose `segments` list holds grapheme texts, **When** it is created, **Then** each is resolved to
   that grapheme's sound; a grapheme with more than one sound needs a phoneme label to choose (Assumption A1).
3. **Given** an existing asset, **When** `library_update_asset` is called with a new `language`, **Then** VALIDATION
   (the language is immutable); with `text` it updates, and the key and id are unchanged.
4. **Given** a word that live content references, **When** `library_delete_asset` is called, **Then** the tool
   answers `isError` with code `REFERENCED` and the usages, and the message says what to do next.
5. **Given** a duplicate text in the language, **When** an asset is created, **Then** CONFLICT, not a crash.
6. **Given** a grapheme, **When** `library_add_grapheme_sound`, `library_update_grapheme_sound` and
   `library_remove_grapheme_sound` are called, **Then** they behave as the REST sound routes (unique per phoneme;
   removal refused while a word segment or content uses the sound).

---

### User Story 3 - An AI client attaches audio and images (Priority: P2)

An `edit` token sets or removes audio on a sound, word, syllable or sentence, and the image of a grapheme, sending the
file as base64 in the tool call.

**Why this priority**: completes the page's editor abilities; needs the write tools first.

**Independent Test**: set a valid MPEG file on a word through `library_set_audio`; the word reports audio and a
fingerprint; a file whose first bytes do not match its declared type is refused as on REST.

**Acceptance Scenarios**:

1. **Given** a word, **When** `library_set_audio` is called with `assetId`, `mimeType: "audio/mpeg"` and valid
   `dataBase64`, **Then** the word has audio; removing it clears it.
2. **Given** a grapheme, **When** `library_set_audio` is called without `soundId`, **Then** VALIDATION asks for the
   sound (audio belongs to a sound); with a `soundId` it is set on that sound.
3. **Given** a payload over 5 MB decoded, a non-audio type or content that does not match its type, **Then** the
   tool errors with VALIDATION and a message naming the rule; nothing is stored.
4. **Given** a grapheme, **When** `library_set_image` is called with png, jpeg or webp, **Then** the grapheme has an
   image; for any other asset type, VALIDATION.

---

### User Story 4 - An AI client bulk-imports with a dry run (Priority: P1)

An `edit` token sends up to 500 items of one type to `library_upsert_assets`. By default nothing is written: it
returns what would be created, changed (before and after), left unchanged and in conflict, with a `planHash`. The
client applies it with `dryRun: false` and the dry run's `expectedPlanHash`.

**Why this priority**: the ticket's bulk path (a word list of 500-1,000 words); the safe flow is what makes an AI
import acceptable.

**Independent Test**: dry-run a batch, apply it, run the same batch again (all `unchanged`); change the library
between dry run and apply with an `expectedPlanHash` (CONFLICT).

**Acceptance Scenarios**:

1. **Given** a batch with 2 new words and 1 existing word with a changed gloss, **When** called with defaults,
   **Then** `created` has 2, `changed` has 1 `{key, before, after}`, `unchanged` is 0, `conflicts` is empty, a
   `planHash` is returned and **no row, registry row or file changed**.
2. **Given** that plan, **When** called with `dryRun: false`, **Then** it is applied in one transaction with its
   registry writes, and a re-run of the same batch reports everything `unchanged`.
3. **Given** a batch with a duplicate text, an unresolved reference (a segment grapheme that does not exist) or an
   invalid item, **When** dry-run, **Then** each is listed in `conflicts[{item, reason}]`; **when** applied,
   **Then** CONFLICT listing them and nothing is written (D2).
4. **Given** `expectedPlanHash` from a dry run and a library change in between, **When** applied, **Then** CONFLICT
   saying the library changed and to dry-run again; nothing is written.
5. **Given** more than 500 items, **Then** VALIDATION. **Given** an item matching an existing asset by natural key
   (`text`, or `label` for a phoneme) in the language, **Then** it is an update, never a second asset; the tool never
   deletes anything.
6. **Given** a failure part-way through an apply (any item fails at write time), **Then** every item of the call is
   rolled back, registry rows included.
7. **Given** an apply running and `MCP_UPSERT_CONCURRENCY` 1, **When** a second apply waits more than 15 s for its turn
   at the gate, **Then** it is refused with CONFLICT ("Another library import is running; try again shortly") and
   writes nothing (FR-019).
8. **Given** another apply, in this instance or another, holds the import lock of a language, **When** an apply for
   that language starts, **Then** it is refused at once with CONFLICT ("An import for <language> is already running;
   try again shortly"), its transaction rolled back and nothing written (FR-019).
9. **Given** a grapheme whose highest sound `sortOrder` is n (gaps allowed), **When** an apply adds sounds to it,
   **Then** they are numbered n + 1, n + 2, ... in batch order; a new grapheme's sounds are numbered from 0 (FR-017).

---

### User Story 5 - Tokens carry exactly their permission (Priority: P1)

`tools/list` shows only the tools the token may call, and the handler checks again. An `upload` token (contributor)
gets read tools only. A token whose owner was removed from the allowlist is refused.

**Why this priority**: AI tokens act on children's learning content; the permission model is the safety net.

**Independent Test**: list and call tools with an `upload` token, an `edit` token, an `edit` token whose owner has been
demoted to contributor, and a token whose owner was removed.

**Acceptance Scenarios**:

1. **Given** an `upload` token, **When** tools are listed, **Then** only `requires: read` tools appear; calling a
   write tool by name answers FORBIDDEN.
2. **Given** an `edit` token of an admin or user owner, **When** a write tool runs, **Then** it acts as role `user`.
3. **Given** an `edit` token whose owner is now a contributor, **Then** it behaves as an `upload` token (the role cap
   of `mcp-tokens.strategy.ts` still applies).
4. **Given** a removed owner (off the allowlist; their tokens are also deleted), **Then** authentication fails.
5. **Given** every write call, **Then** one structured log line carries the tool name, token id and affected asset
   ids; it never carries the token, the owner's email or file contents.

---

### User Story 6 - Tools are organised one way (Priority: P1)

A developer adds tools for a feature by adding a `ToolModule` in that feature and one `mcp.register(...)` line in
`buildCms`. A new asset type is one adapter file and a schema, not new tools. A catalogue and a contract test keep the
public tool names honest.

**Why this priority**: every later MCP ticket (CLT-145, CLT-156, ...) builds on this.

**Independent Test**: the architecture scenarios fail if `src/features/mcp/` imports a feature; the contract
scenario fails for a registered tool with no catalogue entry or no scenario; a test registers a sixth asset type
adapter and the generic tools handle it with no new tool.

**Acceptance Scenarios**:

1. **Given** `src/features/mcp/`, **Then** no file imports another feature (scenario, like the architecture test).
2. **Given** a registered tool with a name outside `^[a-z][a-z0-9_]{0,63}$`, a duplicate name, a write tool marked
   `readOnlyHint`, or a `delete` tool not marked `destructiveHint`, **Then** registration (or the contract test)
   fails.
3. **Given** a registered tool absent from `docs/mcp-tools.md` or without a scenario tagged `@tool:<name>`,
   **Then** the contract scenario fails naming it.
4. **Given** an adapter for a made-up sixth type, **When** registered, **Then** the generic create, update, delete,
   list and upsert tools accept `type: "<new>"` and the tool list is unchanged.

### User Story 7 - An AI client connects over HTTP (Priority: P1)

An MCP client (Claude Code, Claude Desktop) connects to `POST /api/mcp` with `Authorization: Bearer crmcp_...`, and
runs `initialize`, `tools/list` and `tools/call`. Each request is independent (stateless, JSON responses, no SSE).

**Why this priority**: without it no AI client can use any tool; it is the part CLT-128 used to own.

**Independent Test**: over `supertest` on mock and Postgres, call each JSON-RPC method with an `edit` token, an `upload`
token and bad credentials; read the status codes and headers below.

**Acceptance Scenarios**:

1. **Given** a valid bearer token and `Accept: application/json, text/event-stream`, **When** `initialize`,
   `tools/list` and `tools/call` are POSTed, **Then** each answers 200 with a JSON-RPC result; a notification answers 202.
2. **Given** no token, a malformed, unknown or removed-owner token, or only a session cookie, **Then** 401 in the
   standard error envelope with `WWW-Authenticate: Bearer realm="cl-cms-mcp"` (not a JSON-RPC error). The check runs
   before the body is read: a 9 MB unauthenticated body gets 401, not 413.
3. **Given** a valid token and `GET` or `DELETE`, **Then** 405 with `Allow: POST`. With no token, 401 comes first.
4. **Given** a JSON-RPC batch (an array body), **Then** 400 with JSON-RPC error -32600 before the transport sees it.
5. **Given** a body over 8 MB with a valid token, **Then** 413 `PAYLOAD_TOO_LARGE` in the standard envelope.
6. **Given** an `Accept` header lacking `application/json, text/event-stream`, **Then** 406.
7. **Given** an `upload` token, **When** `tools/list` runs, **Then** only read tools; calling a write tool gives an
   `isError` result with `FORBIDDEN`. An `edit` token can call write tools.
8. **Given** 120 POSTs in 60 s by one owner (any of their tokens), **Then** the 121st is 429 with `Retry-After` and
   `RateLimit-*` headers; a write `tools/call` counts against a second bucket of 30 per 60 s; reads never do.
9. **Given** `MCP_ENABLED=false`, **Then** every request to `/api/mcp` is 404.
10. **Given** any tool result, **Then** it carries `structuredContent` and one `text` part with the same JSON;
    `isError` is true for a ToolError; audio and image URLs in results are absolute.

---

### Edge Cases

- Unknown language in any tool: VALIDATION naming it (the REST message). Unicode text is NFC-normalised by the REST
  schemas the tools reuse; the natural-key match uses the normalised text.
- `id` that is a malformed uuid: VALIDATION, never a lookup. A `key` for another language than `language` given: NOT_FOUND.
- Two items in one upsert batch with the same natural key: conflict `duplicate in batch`, both reported.
- A base64 string with invalid characters or padding: VALIDATION. An empty file: VALIDATION (as REST: 400 empty).
- A tool throwing an unexpected error: `isError` with code `INTERNAL` and a generic message; nothing from the
  stack or the database leaks.
- A tool call racing a REST edit: the same repository atomicity applies; a lost race surfaces as CONFLICT.

## Requirements *(mandatory)*

### Functional Requirements

**Registry contract (`src/features/mcp/`)**

- **FR-001**: `mcp.registry.ts` MUST define `ToolModule` and `ToolDefinition` and a registry with `register(module)`,
  `listTools(ctx)` and `callTool(ctx, name, input)`. The feature MUST import no other feature; it receives its
  dependencies (token principal resolver, logger) as ports wired in `buildCms`.
- **FR-002**: A `ToolDefinition` MUST have `name`, `title`, `description` (written for the model), `inputSchema` and
  `outputSchema` (Zod; converted to JSON Schema for `tools/list`), `annotations` (`readOnlyHint`, `destructiveHint`,
  `idempotentHint`), `requires` (`read` | `upload` | `edit`) and `handler(ctx, input)`. The handler calls the service
  layer, never REST routes. `ctx` carries `user`, `role` and `tokenId`.
- **FR-003**: Names MUST match `<domain>_<verb>[_<noun>]`, snake_case, `[a-z][a-z0-9_]{0,63}`, no dots. A duplicate
  name MUST fail registration. Names are public API once released: a rename is a new tool plus a deprecated old one.
- **FR-004**: `callTool` MUST re-check the permission, validate the input with the tool's schema (a failure is a
  VALIDATION tool error with the Zod issues), run the handler, validate nothing it should not leak, and map errors per
  FR-020. Unknown tool: NOT_FOUND tool error.
- **FR-005**: `listTools(ctx)` MUST return only the tools the token may call. Permission: `read` = any valid token;
  `upload` = an `upload` or `edit` token; `edit` = an `edit` token whose effective role is an editor role.
- **FR-006**: A ctx builder MUST turn a bearer header into a principal `{ tokenId, permission, user }` through a port
  supplied by `mcp-tokens` (D7), refusing a missing, malformed, unknown or removed-owner token. The ctx also carries
  `publicBase`, the absolute origin for URLs in results (A3), supplied by the caller of `authenticate`.
- **FR-007**: Every write tool call MUST log one structured line: tool name, token id, outcome and affected asset ids
  (CLT-145's audit log later replaces the sink). Inputs (file bytes included) are never logged.
- **FR-008**: Modules register from `buildCms` like routers: `mcp.register(libraryTools({ phonics, library,
  snapshots }))`. A feature never imports another feature's tools.

**MCP server over HTTP (`src/features/mcp/`, mounted in `buildCms`)**

- **FR-030** (D9): `POST /api/mcp` MUST be a stateless Streamable HTTP endpoint: `sessionIdGenerator: undefined`,
  `enableJsonResponse: true`, no SSE. With a valid token, any other method answers 405 with `Allow: POST`. A JSON-RPC
  batch (array body) answers 400 / JSON-RPC -32600 before reaching the transport. `Accept` lacking
  `application/json, text/event-stream` answers 406.
- **FR-031** (D10): The endpoint MUST live in the same API process at `/api/mcp` (the VM Caddy forwards only `/api/*`
  and `/health/*`). Its JSON body limit is `8mb`; over it, 413 `PAYLOAD_TOO_LARGE` in the standard envelope
  (`src/shared/http/errors.ts`). No infra or devops change.
- **FR-032** (D11): `Access` MUST gain the value `'token'`, used only by this mount. The guard calls
  `registry.authenticate(headers)`, stores the ctx in `res.locals`, and refuses with HTTP 401 in the standard error
  envelope plus `WWW-Authenticate: Bearer realm="cl-cms-mcp"` (not a JSON-RPC error). Session cookies are refused
  (bearer only). The guard runs before the 8 MB body parser. Order: no token -> 401; valid token and a non-POST
  method -> 405.
- **FR-033** (D12): Rate limits MUST use `createRateLimiter` (`src/shared/http/rate-limit.ts`), per instance and in
  memory, keyed by the **token owner's email, lowercased** (`tokenId` is still logged). Two fixed 60 s buckets:
  `MCP_RATE_MAX` (default 120) on every `POST /api/mcp`, and `MCP_WRITE_RATE_MAX` (default 30) only on a `tools/call`
  of a tool whose `requires` is not `read`, charged after body parse and before the transport. Over the limit: 429
  with `Retry-After` and `RateLimit-*`. The existing per-IP `/api` limiter still applies.
- **FR-034** (D13, D14): The SDK is `@modelcontextprotocol/sdk` pinned at `1.32.2`, using the low-level `Server`. The handler
  for `ListToolsRequestSchema` returns `registry.listTools(ctx)` (precomputed JSON Schemas); the handler for
  `CallToolRequestSchema` delegates to `registry.callTool(ctx, name, args)`. `McpServer.registerTool` MUST NOT be
  used (it validates before permission and breaks the VALIDATION details shape). Capabilities are
  `{ tools: { listChanged: false } }` and no resources capability. A result is `structuredContent` plus one `text`
  part holding `JSON.stringify(structuredContent)`, with `isError` taken from the ToolError.
  `createMcpServer(registry, ctx)` builds a Server and a transport per POST and closes both on `res` `close`.
- **FR-035** (D15): `MCP_ENABLED` MUST gate the router: when false it answers 404. Default true outside production; in
  production it is required (env validation fails without it). `MCP_ENABLED`, `MCP_RATE_MAX` and
  `MCP_WRITE_RATE_MAX` are documented in `env.README.md` and `.env.example`.
- **FR-036** (D15): `docs/openapi.yaml` MUST document one `post` on `/api/mcp`: bearer security, an opaque JSON-RPC
  body, responses 200/202/400/401/405/406/413/429, and a description pointing to `docs/mcp-tools.md`. Tools stay out
  of OpenAPI; the existing contract test keeps passing.
- **FR-037**: `docs/mcp-tools.md` MUST gain "Connect a client" (Claude Code and Claude Desktop config against
  `/api/mcp` with a `crmcp_` token) and "Add a tool module" (folder layout, `ToolModule`, registering in `buildCms`,
  catalogue entry, `@tool:` Gherkin, contract test) for later feature tickets.
- **FR-038**: HTTP scenarios MUST cover: write-rate counting, a refused session cookie, a refused batch, 401 before
  body parsing (9 MB unauthenticated gets 401, not 413), 405 order, 406, and `MCP_ENABLED=false` giving 404; on mock
  and Postgres.

**Library tools (`src/features/library/mcp/`)**

- **FR-010**: `library.tools.ts` MUST export `libraryTools(deps): ToolModule`; schemas in `library.tool-schemas.ts`
  reuse the REST `*.validation.ts` schemas (`.omit`/`.extend`, never a re-typed shape); `asset-types/{grapheme,
  phoneme,word,syllable,sentence}.ts` are the adapters; `library.references.ts` holds the reference resolver (FR-013a).
- **FR-011**: Read tools (`requires: read`): `library_get_summary`, `library_list_assets` (filters `language`, `type`,
  `q`, `tag`, `audio`, `usedBy`, `sort`, `limit`, `offset`; the REST caps), `library_get_asset`,
  `library_get_asset_usages`, `library_list_snapshots`, `library_get_snapshot` (`id`, or `latest: true` + `language`).
- **FR-012**: Write tools (`requires: edit`): `library_create_asset` (a discriminated union on `type`),
  `library_update_asset` (language immutable), `library_delete_asset` (`destructiveHint`; `REFERENCED` with usages),
  `library_upsert_assets`, `library_add_grapheme_sound` (a phoneme by id or label), `library_update_grapheme_sound`,
  `library_remove_grapheme_sound`, `library_set_audio`, `library_remove_audio`, `library_set_image`,
  `library_remove_image`, `library_create_snapshot` (`unchanged: true` when nothing changed; a snapshot is not a
  publish).
- **FR-013**: Assets are identified everywhere by `id` (uuid) or `key` (registry key, e.g. `sw.word.kitabu`); exactly
  one of the two.
- **FR-013a** (A1): Asset references inside items (word segments, grapheme sounds, syllable and sentence references)
  go through one **reusable reference resolver** in the library MCP module, not word-specific code. Each asset type
  registers the reference forms it accepts (id, key, text, or a composite such as `{ grapheme, phoneme }`). A new
  form is one resolver entry, never a new tool or column.
- **FR-014**: Generic tools take `type` and dispatch to an asset-type adapter; a new type is one adapter plus its
  schema, no new tool. Type-specific tools exist only where the shape differs (grapheme sounds).
- **FR-015**: `library_set_audio` takes `assetId` or `assetKey` (exactly one), optional `soundId`, `mimeType` (mpeg, wav, ogg,
  webm), `dataBase64`; at most 5 MB decoded; the same type, emptiness and content-signature checks as REST. Images
  use the REST image limits and types. No upload URLs (D4).
- **FR-016**: `languages_list` lives in `src/features/languages/mcp/languages.tools.ts` (`languagesTools(deps)`),
  `requires: read` (D6); CLT-156 adds the rest of that module.

**Upsert**

- **FR-017**: `library_upsert_assets` takes `language`, `type`, `items[]` (1-500), `dryRun` (default `true`) and optional
  `expectedPlanHash`. Items match by natural key within the language: `text` for grapheme, word, syllable and
  sentence; `label` for a phoneme. It never deletes: a grapheme's `sounds` are added, never removed. New sounds of an
  existing grapheme are numbered after its highest `sortOrder` (max + 1, then on in batch order; gaps stay), read in
  the apply's transaction from the locked rows; a new grapheme's sounds start at 0 (R19, `docs/mcp-tools.md`).
- **FR-018**: Dry run writes nothing and returns `{ created[], changed[{key, before, after}], unchanged, conflicts[{item,
  reason}], planHash }`. Conflicts: duplicates in the batch, unresolved references, validation failures. `planHash` is
  a SHA-256 over the canonical plan including the before-state of every changed item.
- **FR-019**: Apply (`dryRun: false`) MUST carry `expectedPlanHash` (VALIDATION otherwise) and MUST recompute the plan
  inside its transaction under locks (R19); it refuses with CONFLICT when the hash differs. A plan with any conflict is refused with CONFLICT listing them and writes nothing (D2). Otherwise
  every write runs in one transaction with its registry writes, applied by an explicit `UpsertAssetsWorkflow` (all or nothing, on the mock and on Postgres). The tool
  description states the import order: phonemes, graphemes (+ sounds), words, syllables, sentences.
  Applies MUST wait for an in-process gate before any transaction opens (R19, "Pool trade-off"): at most
  `MCP_UPSERT_CONCURRENCY` (default 1) run at once per process, and one that waits more than 15 s for its turn is
  refused with CONFLICT ("Another library import is running; try again shortly") and writes nothing; dry runs are not
  gated. In Postgres mode start-up fails unless `2 x MCP_UPSERT_CONCURRENCY < PG_POOL_MAX`, and warns below
  `2 x MCP_UPSERT_CONCURRENCY + 2`. The per-language import lock MUST be a try-lock (`pg_try_advisory_xact_lock`; the
  mock refuses the same way): an apply for a language whose import lock another apply holds, in this instance or
  another, is refused at once with CONFLICT ("An import for <language> is already running; try again shortly"), its
  transaction rolled back and nothing written. Both CONFLICTs are safe to retry.

**Errors, docs, tests**

- **FR-020**: `AppError` codes map to tool errors `{ isError: true, code, message }` with `code` one of VALIDATION,
  NOT_FOUND, CONFLICT, REFERENCED, FORBIDDEN, plus INTERNAL for anything unexpected (Assumption A6). Messages tell the
  model what to do next. `REFERENCED` carries `usages`.
- **FR-021**: `docs/mcp-tools.md` MUST catalogue every registered tool (name, title, `requires`, annotations,
  input, output, errors, example). A contract scenario fails when a registered tool has no catalogue entry or no
  Gherkin scenario, or a catalogue entry names no registered tool.
- **FR-022**: Every tool has Gherkin scenarios that run on the mocks (`npm test`) and on Postgres (`npm run test:db`),
  including upsert dry run versus apply and a plan-hash mismatch.
- **FR-023**: Backend gates pass: typecheck, lint, `test:coverage` >= 80%, `test:db`. The REST API is unchanged: the
  only `docs/openapi.yaml` change is the single `/api/mcp` `post` (FR-036). The only new dependency is
  `@modelcontextprotocol/sdk`, justified per the constitution in research.md R11.

### Key Entities

- **ToolDefinition / ToolModule**: one tool, and a feature's list of tools plus its dependencies.
- **ToolContext**: `{ user, role, tokenId, permission, publicBase }` of the caller, built from a resolved MCP token.
- **McpServer per request**: a low-level SDK `Server` plus a stateless transport, built from `(registry, ctx)` for one POST and closed after it.
- **Asset-type adapter**: per asset type, how to create, update, delete, find by natural key, plan an upsert item,
  and which audio/image targets exist. Hides phonics versus library ownership from the tools.
- **UpsertPlan**: `{ created, changed, unchanged, conflicts, planHash }` computed from the batch and the current library.
- **Asset identifier**: `{ id } | { key }`, resolved to the registry id by the registry (`library_assets`).

## Success Criteria *(mandatory)*

- **SC-001**: An AI client can perform every editor action of the Language library page through tools, and each
  outcome equals the REST outcome for the same input (verified scenario by scenario).
- **SC-002**: A 500-item word batch is imported with one dry run and one apply; a repeat reports all unchanged.
- **SC-003**: An `upload` token can call no write tool; a removed owner's token authenticates to nothing.
- **SC-004**: Adding an asset type needs one adapter file and one schema, shown by a test, with zero new tools.
- **SC-005**: A registered tool with no catalogue entry or scenario fails the build.
- **SC-006**: Backend gates pass at every task commit; coverage stays >= 80%.

## Assumptions

- **A1 (word segments; user decision, confirmed)**: REST segments are **sound ids** (a grapheme-phoneme pair; a
  grapheme may have several). Tool input is polymorphic through the reusable reference resolver (FR-013a). For word
  segments the accepted forms are a sound id, a grapheme (id or text), or `{ grapheme, phoneme }` (phoneme label or
  uuid). A grapheme with exactly one sound resolves to it; with several and no `phoneme`, VALIDATION listing its
  phonemes; with none, VALIDATION. **Storage is unchanged** (`word_segments.sound_id`, no migration). Syllables and
  sentences use the same resolver for their references. A test proves a new reference form needs one resolver entry,
  not a new tool or column.
- **A2** (confirmed): Tool parameters name the language `language` everywhere; adapters map it to the REST schemas'
  `languageCode`.
- **A3** (changed): Audio and image URLs in results are **always absolute**: `PUBLIC_API_BASE` when set, otherwise the
  `/api/mcp` request origin (`publicBaseOf`, the same rule as REST). Never relative.
- **A4**: Text input is normalised exactly as REST does (NFC, trim) by reusing its schemas: the field schemas are exported (`phonicsFields` from the phonics index, `libraryFields` from `library.validation.ts`) and the adapters add only descriptions, so a REST limit change reaches the tools. The library tools import the phonics index for these schemas only (one way, no cycle); services still arrive as ports. A key given to a tool is NFC and trimmed, with its type and slug lower-cased.
- **A5**: Tool results are the REST representations (phonics `Grapheme`/`Word`, library `LibraryAssetDetail`,
  snapshots), not new shapes.
- **A6** (confirmed): `INTERNAL` is added to the five ticket codes so an unexpected failure is still a well-formed tool error.
- **A7**: `callTool` returns the structured result or the error `{ isError, code, message }`; the HTTP layer renders
  it as `structuredContent` plus one JSON text part (FR-034).

## Out of Scope

- Tools for other features: manifests, gameplay data, game library, review, publish request, and the rest of the
  languages module (CLT-156); each gets its own ticket, blocked by CLT-155.
- MCP resources (CLT-131 adds a resources handler to this server later), SSE, stateful sessions, a shared (multi-instance)
  rate-limit store, any infra or devops change, any frontend (including a tool list on the "MCP & developer tools" page at `/tokens`).
- Publishing, `request_publish` (CLT-145), review actions (CLT-126), audio versions (CLT-123), UI text (CLT-124),
  gameplay data and manifests, any frontend.
- Upload URLs for large files (D4); `library_set_audio` for `upload` tokens (D3; CLT-125 may revisit).
- Other `languages_*` tools (CLT-156); the persistent audit log (CLT-145).
- Any REST change: `docs/openapi.yaml` gains only the single `/api/mcp` `post` (FR-036).

## Clarifications

### Session 2026-11-09 (orchestrator decisions, from the task)

- **D1 (replaced)** CLT-155 now builds transport, endpoint, SDK wiring and the registry. The registry contract is
  kept, extended with the HTTP layer, in `contracts/mcp-tool-registry-contract.md`. (FR-001 to FR-008, FR-030 to FR-038)
- **D2 upsert conflicts: all-or-nothing** -> apply refuses with CONFLICT listing the conflicts and writes nothing. (FR-019)
- **D3** `upload` tokens get read tools only; no `library_set_audio` for them now. (FR-005, FR-012)
- **D4** audio and images are base64 in the tool call, 5 MB decoded cap; images use the REST image limits; no upload URLs. (FR-015)
- **D5 (replaced)** by D12: the rate limits are in this ticket.
- **D6** `languages_list` is created in `src/features/languages/mcp/languages.tools.ts`. (FR-016)
- **D7** removed-owner refusal: **already enforced** by `createBearerStrategy` (`findAllowlisted` undefined -> `deny`),
  and removing a user already deletes their tokens (`usersModule.onRemoved`). But the strategy returns only a user,
  not the token id or permission the ctx needs, so a resolver is added to `mcp-tokens` and the strategy is rebuilt on
  it (no behaviour change). See research.md R2.
- **D8** `zod` is `^4.6.5`: use native `z.toJSONSchema` (input side `io: "input"`); no new dependency. See research.md R3.

### Session 2026-11-09 (scope change: CLT-128 folded in)

CLT-128 is closed. Where `.ai-workspace/tickets/2026-11-09-CLT-155-scope-addendum.md` disagrees with these decisions,
these win.

- **D9 Transport**: stateless Streamable HTTP, POST only (`sessionIdGenerator: undefined`, `enableJsonResponse: true`,
  no SSE). A valid token with another method gets 405 + `Allow: POST`. A JSON-RPC batch gets 400 / -32600 before the
  transport. (FR-030)
- **D10 Hosting**: same API process at `/api/mcp`; `8mb` JSON limit with the standard 413 envelope; no infra change. (FR-031)
- **D11 Auth guard**: `Access` value `'token'`, only for this mount; 401 in the standard envelope with
  `WWW-Authenticate: Bearer realm="cl-cms-mcp"`; bearer only; runs before the body parser. (FR-032)
- **D12 Rate limits**: per instance, in memory, key = owner email lowercased; `MCP_RATE_MAX=120` on every POST and
  `MCP_WRITE_RATE_MAX=30` on non-read `tools/call`; 429 with `Retry-After` and `RateLimit-*`. (FR-033)
- **D13 SDK**: `@modelcontextprotocol/sdk` pinned at `1.32.2`, low-level `Server`, not `McpServer.registerTool`. (FR-034)
- **D14 Per request**: `createMcpServer(registry, ctx)` per POST, closed on `res` `close`. (FR-034)
- **D15 Endpoint, config, docs, tests**: `/api/mcp` everywhere; one `post` in `docs/openapi.yaml`; `MCP_ENABLED`
  (default true outside production, required in production); no resources capability; the HTTP test list; "Connect a
  client" and "Add a tool module" docs. (FR-035 to FR-038)
- **A1 / A2 / A3**: word segments through the reusable reference resolver, `language` everywhere, absolute URLs
  (see Assumptions). `library_set_audio` also accepts `assetKey`; `library_add_grapheme_sound` accepts a phoneme by id
  or label; `INTERNAL` is accepted; upsert stays all-or-nothing, applied by the `UpsertAssetsWorkflow` class over narrow per-table batch writes (research R18).

### Session 2026-12-03 (CLT-163: the spec catches up with the code, no behaviour change)

- FR-017 states the `sortOrder` rule for sounds an upsert adds, and FR-019 the apply gate (15 s, then CONFLICT) and the
  try-lock CONFLICT, as research R19 and `docs/mcp-tools.md` already described them; User Story 4 gains scenarios 7 to
  9. They are covered by `library.upsert.busy.mcp.feature` (the gate), `library.upsert.pool.mcp.db.feature` (the
  try-lock held elsewhere) and `library.upsert.apply.mcp.feature` (the two sound-order scenarios). R19's "Pool
  trade-off" records a known limitation of very small pools (CLT-163 item 2). CLT-163's own record:
  `specs/042-library-upsert-hardening/`.
