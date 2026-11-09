# Feature Specification: Language library MCP tools

**Feature Branch**: `021-library-mcp-tools`

**Created**: 2026-11-09

**Status**: Draft

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155)

**Input**: CLT-155 "[CMS] F22 · Language library MCP tools (CRUD, upsert with dry run, audio)", epic CLT-154. Blocked
by CLT-128 (MCP server, not started: no `src/features/mcp/` exists). Builds on `specs/019-language-library` (CLT-121,
Done) and `src/features/mcp-tokens` (token strategy, permissions `upload` / `edit`). Relates to CLT-156 (Languages MCP
tools, To Do). Decisions D1-D8 were taken by the orchestrator before this spec; see Clarifications and
[research.md](research.md).

## Overview

An AI client (Claude over MCP) must be able to do everything an editor can do in the Language library page: list,
read, create, update and delete letters (graphemes), phonemes, words, syllables and sentences, attach audio and
images, and bulk-import a whole word list with a dry run first. The same ticket fixes how feature tools are organised
so every later feature adds tools the same way: a tool module lives with its feature, one `ToolDefinition` shape, one
registry in `src/features/mcp/` that imports no feature, registered from `buildCms` like a router.

CLT-128 (the MCP server and transport) has not started, so this ticket also builds the registry contract it needs
(D1): types, registration, permission-filtered `tools/list`, `callTool` with validation, error mapping and write
logging, and a context builder from a resolved MCP token. **No transport, no HTTP or SSE endpoint, no MCP SDK server
is built here.** Tests drive tools through `callTool`; CLT-128 plugs the registry into its server unchanged.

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
client applies it with `dryRun: false`, optionally passing `expectedPlanHash`.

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
  supplied by `mcp-tokens` (D7), refusing a missing, malformed, unknown or removed-owner token.
- **FR-007**: Every write tool call MUST log one structured line: tool name, token id, outcome and affected asset ids
  (CLT-145's audit log later replaces the sink). Inputs (file bytes included) are never logged.
- **FR-008**: Modules register from `buildCms` like routers: `mcp.register(libraryTools({ phonics, library,
  snapshots }))`. A feature never imports another feature's tools.

**Library tools (`src/features/library/mcp/`)**

- **FR-010**: `library.tools.ts` MUST export `libraryTools(deps): ToolModule`; schemas in `library.tool-schemas.ts`
  reuse the REST `*.validation.ts` schemas (`.omit`/`.extend`, never a re-typed shape); `asset-types/{grapheme,
  phoneme,word,syllable,sentence}.ts` are the adapters.
- **FR-011**: Read tools (`requires: read`): `library_get_summary`, `library_list_assets` (filters `language`, `type`,
  `q`, `tag`, `audio`, `usedBy`, `sort`, `limit`, `offset`; the REST caps), `library_get_asset`,
  `library_get_asset_usages`, `library_list_snapshots`, `library_get_snapshot` (`id`, or `latest: true` + `language`).
- **FR-012**: Write tools (`requires: edit`): `library_create_asset` (a discriminated union on `type`),
  `library_update_asset` (language immutable), `library_delete_asset` (`destructiveHint`; `REFERENCED` with usages),
  `library_upsert_assets`, `library_add_grapheme_sound`, `library_update_grapheme_sound`,
  `library_remove_grapheme_sound`, `library_set_audio`, `library_remove_audio`, `library_set_image`,
  `library_remove_image`, `library_create_snapshot` (`unchanged: true` when nothing changed; a snapshot is not a
  publish).
- **FR-013**: Assets are identified everywhere by `id` (uuid) or `key` (registry key, e.g. `sw.word.kitabu`); exactly
  one of the two.
- **FR-014**: Generic tools take `type` and dispatch to an asset-type adapter; a new type is one adapter plus its
  schema, no new tool. Type-specific tools exist only where the shape differs (grapheme sounds).
- **FR-015**: `library_set_audio` takes `assetId` (or `assetKey`), optional `soundId`, `mimeType` (mpeg, wav, ogg,
  webm), `dataBase64`; at most 5 MB decoded; the same type, emptiness and content-signature checks as REST. Images
  use the REST image limits and types. No upload URLs (D4).
- **FR-016**: `languages_list` lives in `src/features/languages/mcp/languages.tools.ts` (`languagesTools(deps)`),
  `requires: read` (D6); CLT-156 adds the rest of that module.

**Upsert**

- **FR-017**: `library_upsert_assets` takes `language`, `type`, `items[]` (1-500), `dryRun` (default `true`) and optional
  `expectedPlanHash`. Items match by natural key within the language: `text` for grapheme, word, syllable and
  sentence; `label` for a phoneme. It never deletes: a grapheme's `sounds` are added, never removed.
- **FR-018**: Dry run writes nothing and returns `{ created[], changed[{key, before, after}], unchanged, conflicts[{item,
  reason}], planHash }`. Conflicts: duplicates in the batch, unresolved references, validation failures. `planHash` is
  a SHA-256 over the canonical plan including the before-state of every changed item.
- **FR-019**: Apply (`dryRun: false`) MUST recompute the plan; with `expectedPlanHash` it refuses with CONFLICT when
  the hash differs. A plan with any conflict is refused with CONFLICT listing them and writes nothing (D2). Otherwise
  every write runs in one transaction with its registry writes (all or nothing, on the mock and on Postgres). The tool
  description states the import order: phonemes, graphemes (+ sounds), words, syllables, sentences.

**Errors, docs, tests**

- **FR-020**: `AppError` codes map to tool errors `{ isError: true, code, message }` with `code` one of VALIDATION,
  NOT_FOUND, CONFLICT, REFERENCED, FORBIDDEN, plus INTERNAL for anything unexpected (Assumption A6). Messages tell the
  model what to do next. `REFERENCED` carries `usages`.
- **FR-021**: `docs/mcp-tools.md` MUST catalogue every registered tool (name, title, `requires`, annotations,
  input, output, errors, example). A contract scenario fails when a registered tool has no catalogue entry or no
  Gherkin scenario, or a catalogue entry names no registered tool.
- **FR-022**: Every tool has Gherkin scenarios that run on the mocks (`npm test`) and on Postgres (`npm run test:db`),
  including upsert dry run versus apply and a plan-hash mismatch.
- **FR-023**: Backend gates pass: typecheck, lint, `test:coverage` >= 80%, `test:db`. The REST API is unchanged: no
  operation in `docs/openapi.yaml` is added or changed.

### Key Entities

- **ToolDefinition / ToolModule**: one tool, and a feature's list of tools plus its dependencies.
- **ToolContext**: `{ user, role, tokenId, permission }` of the caller, built from a resolved MCP token.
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

- **A1 (word segments, NEEDS the orchestrator's confirmation)**: the ticket says word `segments` "accept grapheme ids
  or texts", but REST segments are **sound ids** (a grapheme-phoneme pair; a grapheme may have several). Assumed:
  each segment is a sound uuid, or a grapheme (uuid or text), or `{ grapheme, phoneme }` (phoneme label or uuid) to
  choose among several sounds. A grapheme with exactly one sound resolves to it; with several and no `phoneme`, the
  item errors (VALIDATION, listing the grapheme's phonemes); with none, it errors. Sound uuids pass through as in REST.
- **A2**: Tool parameters name the language `language` (as the REST list and the ticket's upsert do); adapters map
  it to the REST schemas' `languageCode`.
- **A3**: Public audio URLs in results use `publicApiBase` when configured, otherwise they are server-relative paths
  (MCP has no request origin).
- **A4**: Text input is normalised exactly as REST does (NFC, trim) by reusing its schemas.
- **A5**: Tool results are the REST representations (phonics `Grapheme`/`Word`, library `LibraryAssetDetail`,
  snapshots), not new shapes.
- **A6**: `INTERNAL` is added to the five ticket codes so an unexpected failure is still a well-formed tool error.
- **A7**: Registered tools return structured content plus a JSON text rendering (what CLT-128's server emits); this
  ticket's `callTool` returns the structured result and the error `{ isError, code, message }`.

## Out of Scope

- The MCP server, transport, HTTP/SSE endpoint, SDK wiring, protocol handshake and any MCP write rate limit (CLT-128, D5).
- Publishing, `request_publish` (CLT-145), review actions (CLT-126), audio versions (CLT-123), UI text (CLT-124),
  gameplay data and manifests, any frontend.
- Upload URLs for large files (D4); `library_set_audio` for `upload` tokens (D3; CLT-125 may revisit).
- Other `languages_*` tools (CLT-156); the persistent audit log (CLT-145).
- Any REST change: `docs/openapi.yaml` is untouched.

## Clarifications

### Session 2026-11-09 (orchestrator decisions, from the task)

- **D1 CLT-128 boundary** -> this ticket builds the registry contract and the ctx builder, no transport or SDK
  server; tests drive tools through `callTool`; the contract is written in `contracts/mcp-tool-registry-contract.md`
  so CLT-128 adopts it as is. (FR-001 to FR-008)
- **D2 upsert conflicts: all-or-nothing** -> apply refuses with CONFLICT listing the conflicts and writes nothing. (FR-019)
- **D3** `upload` tokens get read tools only; no `library_set_audio` for them now. (FR-005, FR-012)
- **D4** audio and images are base64 in the tool call, 5 MB decoded cap; images use the REST image limits; no upload URLs. (FR-015)
- **D5** no MCP write rate limit here; deferred to CLT-128.
- **D6** `languages_list` is created in `src/features/languages/mcp/languages.tools.ts`. (FR-016)
- **D7** removed-owner refusal: **already enforced** by `createBearerStrategy` (`findAllowlisted` undefined -> `deny`),
  and removing a user already deletes their tokens (`usersModule.onRemoved`). But the strategy returns only a user,
  not the token id or permission the ctx needs, so a resolver is added to `mcp-tokens` and the strategy is rebuilt on
  it (no behaviour change). See research.md R2.
- **D8** `zod` is `^4.6.5`: use native `z.toJSONSchema` (input side `io: "input"`); no new dependency. See research.md R3.
