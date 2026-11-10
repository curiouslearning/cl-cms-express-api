# Tasks: MCP server core + language library MCP tools

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `<type>(library-mcp): <TaskID> <summary>` (`feat(mcp)` for T001-T013,
`feat(languages)` for T017), body `Spec: specs/021-library-mcp-tools/tasks.md#<TaskID>` and the trailer
`Refs: CLT-155`. `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80 %) and `npm run test:db` pass
before each commit (Docker, see CLAUDE.md). Scenarios are written first and seen to fail (Red) inside each task. MCP
scenarios live in `*.mcp.feature` with steps in `*.mcp.api.steps.ts` (so `test:db` runs them on Postgres) and carry a
`@tool:<name>` tag per tool; from T005 every task that registers a tool adds its `docs/mcp-tools.md` entry and tagged
scenarios in the same commit (the contract scenario fails otherwise). No migration anywhere in this feature; the only
`docs/openapi.yaml` change is the single `/api/mcp` `post` in T011. "Mock" = `npm test`; "Postgres" = `npm run test:db`.

## Phase 1: Registry contract and wiring

- [x] T001 [US6] Registry core: types, `register`, `listTools`, schema generation.
  - **Red first**: `mcp.registry.service.feature` (fakes only): registering a tool with a bad name (`Foo`, `a.b`,
    65 chars), a duplicate name, a write tool with `readOnlyHint: true`, a name starting `*_delete_*` without
    `destructiveHint`, or a schema `z.toJSONSchema` cannot convert, fails with a message naming the tool;
    `listTools` returns each tool's JSON Schema (input `io: input`, so a `.transform` and `z.coerce` field converts)
    and only the tools a ctx may call (`read` / `upload` / `edit` x `upload` token, `edit` token, `edit` token with a
    contributor role); an architecture scenario: no file under `src/features/mcp/` imports another feature.
  - **Add**: `src/features/mcp/{index.ts, mcp.registry.ts, mcp.schema.ts}` (`defineTool`, `createMcpRegistry`
    without `callTool` yet), `__tests__`.

- [x] T002 [US5, US6] `callTool`: validation, error mapping, write log.
  - **Red first**: `mcp.errors.service.feature`: `callTool` re-checks permission (`FORBIDDEN`, identical for hidden and
    unknown names), unknown tool for an allowed name space is `NOT_FOUND`, invalid input is `VALIDATION` with Zod issues
    in `details`, `AppError`s map as in research R6 (a `ReferencedError` keeps `usages`/`contentCount`), a thrown
    non-`AppError` is `INTERNAL` with a fixed message and logs the cause at `error`; every `requires: edit` call logs
    one `mcp tool write` line with tool, tokenId, `assetIds` from `ctx.touched`, `ok` (failure included); the line has
    no input, no email, no `crmcp_` token.
  - **Add**: `callTool`, `mcp.errors.ts`, the next-step hint table.

- [x] T003 [US5] Token principal resolver (D7).
  - **Red first**: `mcp-tokens` scenarios: `createTokenPrincipalResolver` returns `{ tokenId, permission, user }` for a
    valid token; `null` for no header, a non-Bearer header, a wrong prefix, an unknown token, and an owner who is off
    the allowlist; the role is `lowerRole(owner, TOKEN_ROLE[permission])` (edit token of an admin: `user`; edit token
    of a contributor: `contributor`); the existing bearer strategy scenarios and the access scenarios pass unchanged.
    `registry.authenticate(headers, { publicBase })` (fake resolver) returns a ctx carrying `publicBase` and `ownerKey` (owner email, lowercased) or `null`.
  - **Add**: `mcp-tokens.principal.ts`, `createBearerStrategy` rebuilt on it, index export, `authenticate` in the registry.

- [x] T004 [US6] Wire the registry in `buildCms` and give scenarios a way to call tools.
  - **Red first**: an API-level scenario `mcp.wiring.mcp.feature`: an app built by `createTestContext` exposes
    `mcp`; registering a probe tool in a test module is visible to `listTools` for a real minted token (created
    through `repos.mcpTokens`) and runs through `callTool`; a token for a removed user authenticates to nothing.
  - **Add**: `mcp` in `buildCms`/`Cms`, `createAppWithCms` (`createApp` unchanged), `TestContext.mcp`,
    `test/support/mcp-steps.ts` (Given an "edit"/"upload" token owned by an "admin"/"user"/"contributor"; Given the
    token's owner is removed; When I call the tool "x" with <json>; When I list the tools; Then the result is /is
    an error "CODE"; Then the result "path" equals / has N items), registered with `autoBindSteps` like `api-steps.ts`.

- [x] T005 [US6] Catalogue and contract scenario.
  - **Red first**: `mcp.contract.feature`: for every registered tool a `### \`name\`` entry in `docs/mcp-tools.md`
    with matching `requires` and annotations, and a `@tool:<name>` scenario in some `*.mcp.feature` file; every
    catalogue entry has a registered tool; fixture-based scenarios prove it fails for a tool without an entry and
    for one without a scenario.
  - **Add**: `docs/mcp-tools.md` (conventions, naming, error codes, permission matrix; no tools yet; "Connect a client" and "Add a tool module" arrive in T013),
    the contract steps. A registered probe tool is NOT left in production code.

## Phase 2: MCP server (D9-D15)

- [x] T006 [US7] SDK dependency and MCP config.
  - **Red first**: `config` scenarios: `MCP_ENABLED` defaults to true in development and test, is false when set so, and
    **fails validation when unset in production**; `MCP_RATE_MAX` (default 120) and `MCP_WRITE_RATE_MAX` (default 30)
    are positive integers and a bad value fails with a message naming it; `env-docs.feature` finds all three in
    `env.README.md` and `.env.example`; `app-options` carries them as `mcp: { enabled, rateMax, writeRateMax }`.
  - **Add**: `@modelcontextprotocol/sdk` pinned at `1.32.2` in `package.json` and the lockfile (the only new dependency; read the
    real transitive list from the installed package, put its size in the commit body, run `npm audit --omit=dev` and
    stop and report on a high finding), the three variables in `src/config/env.ts`, `app-options.ts`, `env.README.md`
    and `.env.example`. No behaviour yet.

- [x] T007 [US7] `'token'` access and the guard.
  - **Red first**: `mcp.guard.api.feature` over a test app with a probe router mounted `access: 'token'`: no header,
    malformed, unknown, removed-owner and only-a-session-cookie requests are 401 in the standard envelope with
    `WWW-Authenticate: Bearer realm="cl-cms-mcp"`; a valid token reaches the router with the ctx in `res.locals`; a
    9 MB unauthenticated body on a mount with a body limit is 401, not 413 (the guard runs before the parser); the
    `contract.steps.ts` openapi contract test understands the new access value (extend it only if it asserts per access).
  - **Add**: `Access = ... | 'token'`, `guardsFor('token')` calling `registry.authenticate(req.headers, { publicBase })`
    (`publicBaseOf`), a `res.locals` accessor, the envelope error with the `WWW-Authenticate` header.

- [x] T008 [US7] Per-request server (`createMcpServer`).
  - **Red first**: `mcp.server.service.feature` with a real SDK client over an in-memory or loopback transport:
    `initialize` advertises `{ tools: { listChanged: false } }` and no resources; `tools/list` returns exactly
    `registry.listTools(ctx)` (a probe module in the test); `tools/call` of a permitted tool returns `structuredContent`
    plus one `text` part equal to `JSON.stringify(structuredContent)`; a ToolError returns `isError: true` with its
    `code`, `message` and `details` (VALIDATION issues intact, proving `registerTool` is not used); a hidden tool is
    FORBIDDEN as in the registry; closing the response closes server and transport.
  - **Add**: `src/features/mcp/mcp.server.ts` (low-level `Server`, `ListToolsRequestSchema` and `CallToolRequestSchema`
    handlers, result mapping). Proves the SDK works with Express 5 and zod 4.

- [x] T009 [US7] The `/api/mcp` mount: transport, body limit, `MCP_ENABLED`.
  - **Red first**: `mcp.http.api.feature`: a valid token POSTs `initialize`, `tools/list` and `tools/call` and gets 200
    JSON-RPC results (a notification gets 202), stateless (no session id header, two requests are independent); `GET`
    and `DELETE` with a token are 405 with `Allow: POST` while no token is 401 first; an array body is 400 with
    JSON-RPC `-32600` and never reaches the transport; `Accept` without `application/json, text/event-stream` is 406; a
    body over 8 MB with a token is 413 `PAYLOAD_TOO_LARGE` in the standard envelope; `MCP_ENABLED=false` is 404 for
    every method.
  - **Add**: `src/features/mcp/mcp.http.ts` (router), the mount in `buildCms` (`access: 'token'`, `jsonLimit: '8mb'`),
    `createAppWithCms` carrying `McpConfig`, supertest steps in `test/support/mcp-http-steps.ts`.

- [x] T010 [US7] Rate limits (D12).
  - **Red first**: `mcp.ratelimit.api.feature` with an injected clock: the 121st POST in a window is 429 with
    `Retry-After` and `RateLimit-*`; two tokens of one owner (email in a different case) share the bucket, two owners do
    not; a write `tools/call` counts against the 30 bucket after body parse and before the transport (a refused one
    never reaches the handler and logs nothing as a write), a read `tools/call`, `tools/list` and `initialize` do not; an
    unknown tool name is charged as a write; the window resets; `tokenId` appears in the 429 log line.
  - **Add**: two `createRateLimiter` instances with a key reading the ctx from `req.res?.locals`, a small
    middleware reading the parsed JSON-RPC `tools/call` name through the registry (`tools()`), wired in the router
    after body parse. The per-IP `/api` limiter stays.

- [x] T011 [US7] OpenAPI entry.
  - **Red first**: the existing openapi contract scenario fails with the `/api/mcp` mount undocumented; after the
    change it passes, including for `MCP_ENABLED=false` (the mount stays).
  - **Add**: one `post` on `/api/mcp` in `docs/openapi.yaml`: bearer security, an opaque JSON-RPC body, responses
    200/202/400/401/405/406/413/429, and a description pointing to `docs/mcp-tools.md`. No tool appears in OpenAPI.

- [x] T012 [US7, US5] HTTP Gherkin set over the real wiring.
  - **Red first**: `mcp.http.api.feature` (mock and Postgres through `*.mcp.api.steps.ts`): an `edit` token lists and
    calls a probe write tool and an `upload` token lists reads only and gets `isError` FORBIDDEN on the write; a removed
    owner's token is 401; a demoted owner's `edit` token loses writes at once; every item of FR-038 appears once
    (write-rate counting, session cookie refused, batch refused, 9 MB unauthenticated gets 401 not 413, 405 order, 406,
    `MCP_ENABLED=false` 404); a result URL fixture is absolute from `PUBLIC_API_BASE`, else from the request origin.
  - **Add**: scenarios and steps only (plus any fix they expose); the probe tool lives in test support, not production code.

- [x] T013 [US6, US7] Docs: "Connect a client" and "Add a tool module".
  - **Red first**: `mcp.contract.feature` additionally requires the headings `Connect a client` and `Add a tool module`
    in `docs/mcp-tools.md`, and that the Claude Code and Claude Desktop snippets name `/api/mcp` and a `crmcp_` token.
  - **Add**: "Connect a client" (Claude Code `claude mcp add --transport http ...`, Claude Desktop config, where to mint
    a token, the 401/405/406/413/429 meanings) and "Add a tool module" (folder `src/features/<feature>/mcp/`,
    `ToolModule`, `defineTool`, naming, `requires`, annotations, `ctx.touched`, registering in `buildCms`, catalogue
    entry, `@tool:<name>` Gherkin, the contract test; and the list of per-feature tickets blocked by CLT-155).

## Phase 3: Reads

- [x] T014 [Foundation] Services exposed and `findAssetByKey`.
  - **Red first**: library repository contract (mock and Postgres): `findAssetByKey("sw.word.kitabu")` returns the live
    row; a retired asset's key is not found; an unknown key is undefined. `phonicsModule` and `libraryModule` return
    `services` (existing API scenarios pass unchanged).
  - **Add**: `findAssetByKey` on `LibraryRepository` (mock, Postgres), `services` on both module return types and their
    index exports. No behaviour change.

- [x] T015 [US1] `libraryTools` skeleton, asset id/key resolver, summary/list/get/usages tools.
  - **Red first**: `library.read.mcp.feature` (`@tool:` tags) for `library_get_summary`, `library_list_assets`,
    `library_get_asset`, `library_get_asset_usages`: results equal the REST responses for the same data (summary
    counts, filters, `limit` 200 cap and 201 is VALIDATION, paging, `usedBy`), `id` and `key` give the same asset,
    neither or both is VALIDATION, malformed uuid is VALIDATION, unknown is NOT_FOUND, an `upload` token can call all
    four, an unknown language is VALIDATION.
  - **Add**: `library/mcp/{library.tools.ts, library.tool-schemas.ts, library.tool-support.ts}`, export `libraryTools`
    from `library/index.ts`, register in `buildCms`, catalogue entries.

- [x] T016 [US1] Snapshot read tools.
  - **Red first**: `library.snapshots.mcp.feature`: `library_list_snapshots`, `library_get_snapshot` by `id` and by
    `latest: true` + `language` (neither/both is VALIDATION; no snapshot is NOT_FOUND); `createdBy` is the email for an
    `edit` token and `null` for an `upload` token.
  - **Add**: the two tools, catalogue entries.

- [x] T017 [US1] `languages_list` (D6).
  - **Red first**: `languages.mcp.feature`: `languages_list` returns what `GET /api/languages` returns; an `upload` token
    can call it.
  - **Add**: `src/features/languages/mcp/languages.tools.ts` (`languagesTools(deps)`), export from `languages/index.ts`,
    register in `buildCms`, catalogue entry. CLT-156 extends this module later.

## Phase 4: CRUD

- [x] T018 [US2, US6] Adapter contract; reference resolver; phoneme, syllable and sentence adapters; create/update/delete tools.
  - **Red first**: `library.write.mcp.feature`: `library_create_asset` for `phoneme`, `syllable`, `sentence` (key
    present in the result, duplicate text/label is CONFLICT, unknown language is VALIDATION); `library_update_asset`
    (language passed is VALIDATION, text changes keep id and key); `library_delete_asset` (`REFERENCED` with
    `usages` when an app content uses it; destructive hint); `id` or `key` accepted; an `upload` token gets
    FORBIDDEN and does not see the tools in the list; a write log line per call. A scenario registers a test
    adapter for a made-up type and shows the same three tools accept it with the tool list unchanged (SC-004); the
    reference resolver resolves syllable and sentence references by id, key and text.
  - **Add**: `library.references.ts` (the reusable reference resolver: a per-type registry of reference forms),
    `asset-types/adapter.ts` and the three adapters, the tools (their `type` union is built from the adapters),
    catalogue entries.

- [x] T019 [US2] Grapheme and word adapters, with word segment reference forms (Assumption A1).
  - **Red first**: `library.write.graphemes-words.mcp.feature`: create/update/delete a grapheme (`notes`) and a word
    (`gloss`, `tags`, `segments`); segments given as sound ids, grapheme uuids, grapheme text and `{ grapheme,
    phoneme }`; a grapheme with several sounds and no phoneme is VALIDATION listing its phonemes; an unknown grapheme
    is VALIDATION naming the segment index; deleting a grapheme whose sound a word uses is blocked as on REST; a
    referenced word is `REFERENCED`.
  A scenario registers a made-up reference form in a test and shows words accept it
    with one resolver entry: no new tool, column or schema change (A1); storage stays `word_segments.sound_id`.
  - **Add**: `asset-types/grapheme.ts`, `asset-types/word.ts`, and their reference-form entries in `library.references.ts`.

- [x] T020 [US2] Grapheme sound tools.
  - **Red first**: `library.sounds.mcp.feature`: `library_add_grapheme_sound` (phoneme by id or label; duplicate pair is
    CONFLICT; unknown phoneme VALIDATION), `library_update_grapheme_sound` (phoneme, sortOrder), 
    `library_remove_grapheme_sound` (blocked while a word segment or content uses it: CONFLICT / REFERENCED as REST).
  - **Add**: the three tools, catalogue entries.

- [x] T021 [US2] `library_create_snapshot`.
  - **Red first**: `library.snapshots.write.mcp.feature`: creates a snapshot (`unchanged: false`); a second call with no
    change returns the latest with `unchanged: true`; unknown language VALIDATION; an `upload` token is FORBIDDEN.
  - **Add**: the tool, catalogue entry.

## Phase 5: Media

- [x] T022 [US3] `library_set_audio` and `library_remove_audio`.
  - **Red first**: `library.audio.mcp.feature`: set audio on a word, syllable, sentence, and (with `soundId`) a grapheme
    sound; remove it; a grapheme without `soundId` and a phoneme are VALIDATION; a payload over 5 MB decoded
    (checked before decoding), invalid base64, an empty file, a non-audio `mimeType`, and an MPEG label on WAV bytes
    are refused as on REST and store nothing; the temp file is removed on success and failure; the asset reports
    audio and its fingerprint changes and its `audioUrl` is absolute (`PUBLIC_API_BASE`, else the request origin: A3); an `upload` token is FORBIDDEN.
  - **Add**: base64 + temp-file helper in `library.tool-support.ts`, the two tools, adapter `audio` members, catalogue.

- [x] T023 [US3] `library_set_image` and `library_remove_image`.
  - **Red first**: `library.image.mcp.feature`: png/jpeg/webp set on a grapheme and removed; any other asset type,
    another `mimeType`, over 5 MB, empty, invalid base64 are VALIDATION; the grapheme reports `hasImage`.
  - **Add**: the two tools, grapheme adapter `image` member, catalogue.

## Phase 6: Upsert

- [x] T024 [US4] Narrow batch write methods and the shared unit of work (no repository side-effects).
  - **Red first**: contract scenarios, mock and Postgres, for the new batch methods: `PhonicsRepository`
    `insertPhonemes/updatePhonemes`, `insertGraphemes/updateGraphemes`, `insertGraphemeSounds`, `insertWords/updateWords`,
    `insertWordSegments`, and `TextAssetRepository` `insertMany/updateMany` (syllables, sentences). Each writes **only
    its own table** (a scenario asserts that no registry row, no other table and no other model changes: a call inside a
    unit that is then rolled back leaves nothing, and a call that is committed leaves **no registry row**); each takes the
    unit's transaction handle; a unique clash, a missing row or a vanished row at item *n* throws a typed `BatchError
    { index, reason }`. `UnitOfWork.run(fn)`: commits when `fn` resolves, undoes every write made through the unit when
    it rejects (mock: `atomic`/`MockUnit` undo; Postgres: one `db.transaction`), and rolls back a write made by any
    repository or by the registry writer that received the same handle. Row locks: the language row first, then rows
    by sorted id (Postgres; two concurrent batches do not deadlock). Existing single-row methods behave as before.
  - **Add**: a `UnitOfWork` port in `src/shared/data/` (opaque handle type, `run`), its mock and Postgres
    implementations, the batch methods on both ports, both mocks and both Postgres repositories (each method takes the
    handle as its last argument and writes its own table only), `index.ts` exports. **No** `applyBatch`, and no
    registry call inside any new method (research R18).

- [x] T025 [US4] Upsert planner and dry run.
  - **Red first**: `library.upsert.mcp.feature`: dry run (default) of new, changed and unchanged items for each of the 5
    types returns `created`, `changed[{key, before, after}]`, `unchanged`, `conflicts[{item, index, reason}]` and a
    stable `planHash` (same batch and library gives the same hash; any change gives another); writes nothing (row
    counts, registry and storage unchanged); natural key `text` / `label`; duplicates in the batch, an unresolved
    reference and a validation failure are conflicts; 501 items is VALIDATION; a grapheme's `sounds` are added, none
    removed; the tool description lists the import order.
  - **Add**: `library.upsert.ts` planner, per-adapter `plan`, `library_upsert_assets` (dry-run path), catalogue.

- [x] T026 [US4] `UpsertAssetsWorkflow`: ordered steps in one transaction, `expectedPlanHash`, all-or-nothing.
  - **Red first**: `library.upsert.apply.mcp.feature`: `dryRun: false` applies the plan (rows, registry keys, and a
    repeat run reports all unchanged); a plan with any conflict is `CONFLICT` listing them and writes nothing (D2);
    `expectedPlanHash` that matches applies, one that does not (a REST edit between dry run and apply) is `CONFLICT`
    with "dry-run again" and writes nothing; a failure injected at item *n* (and, separately, at each named step) rolls
    everything back, registry rows included (mock and Postgres); an upload token is FORBIDDEN; the write log carries
    every affected asset id; an architecture scenario: the workflow is the only code that writes registry entries for
    an upsert (no new repository method calls the registry writer) and its step list is the documented one, in order.
  - **Add**: `src/features/library/mcp/library.upsert.workflow.ts` with `UpsertAssetsWorkflow` (plan.md "Workflow
    class"): the transaction owner, steps named and ordered as `resolveReferences` -> `writeAssets` ->
    `writeSoundsAndSegments` -> `writeRegistryEntries` -> `collectTouched`, each a method whose doc comment states what
    it does to which model; hash comparison before the transaction opens; catalogue update.

## Phase 7: Hardening

- [x] T027 [US5, US7] Authorization matrix, write log and write rate limit across every tool.
  - **Red first**: `mcp.authorization.mcp.feature` outline over all registered tools: an `upload` token sees exactly the
    `read` tools and gets FORBIDDEN for each write tool; an `edit` token of an admin or user lists all tools; an `edit`
    token whose owner is demoted to contributor loses the write tools immediately; a removed owner's token is refused
    at `authenticate`; every write tool, once, logs tool, tokenId and asset ids and no secret; over HTTP, every registered
    non-`read` tool is charged to the write bucket and every `read` tool is not (outline over `registry.tools()`).
  - **Add**: scenarios and steps only (plus any fix they expose).

- [x] T028 [Polish] Catalogue completeness, docs, final gates.
  - **Verify**: `docs/mcp-tools.md` reads as a whole (every tool, an example per tool family, the "Connect a client",
    "Add a tool module" and adding-an-asset-type guides); the contract scenario is green; `npm run typecheck`, `npm run lint`,
    `npm run test:coverage`, `npm run test:db`, `npm run build` pass; migrations are unchanged and `docs/openapi.yaml`
    differs from `main` only by the `/api/mcp` `post` (`git diff main -- drizzle` is empty); the only new dependency is
    the SDK. **Manual**: an MCP client (Claude Code) connects to the local API with a minted `edit` token, runs a dry-run
    upsert and applies it; an `upload` token sees reads only; a request without a token gets 401.
  - **Add**: doc fixes and any coverage gaps found; no new behaviour. Suggest (not edit) a `CLAUDE.md` "Adding MCP tools"
    pointer to the orchestrator, since CLAUDE.md changes need the user's instruction.

## Dependencies and order

T001 -> T002 -> T003 -> T004 -> T005 (strictly in order: each tool task needs T005's catalogue check). Phase 2 follows
T005 in order: T006 -> T007 -> T008 -> T009 -> T010; T011 needs T009; T012 needs T010 and T011; T013 needs T012. The
reads start after T013 so the registry and the server are testable before any library tool (T017 `languages_list` may
run any time after T005). T014 before T015. T015 before T016. T018 before T019 and T020; T019 before T020 (graphemes)
and before T025 for word/grapheme planning. T022, T023 need T018-T019. T024 may start after T014 (independent of
tools) but must land before T026. T025 needs T018-T019. T026 needs T024 and T025. T027 and T028 last.

Later feature tickets (CLT-156 languages, manifests, gameplay data, game library, review, publish request) are blocked by
CLT-155 and add a `ToolModule` only; none of them is in this task list.
