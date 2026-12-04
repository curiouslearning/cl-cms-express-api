# Research: MCP server core + language library MCP tools

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155). Decisions D1-D8 come from the
orchestrator's task and the ticket (and its design rules 1-7), D9-D15 and A1-A3 from the 2026-11-09 scope change
(CLT-128 folded into CLT-155; D1 and D5 replaced); R-entries are this spec's technical findings from the
code at `b93158f` (which includes CLT-121).

## Ticket and orchestrator decisions

| ID | Decision | Where it lands |
|---|---|---|
| D1 (replaced) | Build transport, endpoint, SDK wiring and the registry here; the registry contract is kept, extended with the HTTP layer. | R1, R11-R14, `contracts/mcp-tool-registry-contract.md` |
| D2 | Upsert apply is all-or-nothing on conflicts. | R7 |
| D3 | `upload` tokens: read tools only. | R2 |
| D4 | Base64 in the call, 5 MB decoded; images as REST; no upload URLs. | R8 |
| D5 (replaced) | Replaced by D12. | R13 |
| D6 | `languages_list` created in `src/features/languages/mcp/`. | R9 |
| D7 | Removed-owner refusal: reuse the strategy, add a resolver. | R2 |
| D8 | Zod 4 native `toJSONSchema`. | R3 |
| D9 | Stateless Streamable HTTP, POST only; 405 + `Allow: POST`; batch -> 400 / -32600. | R11 |
| D10 | Same process at `/api/mcp`; `8mb` limit, 413 envelope; no infra change. | R12 |
| D11 | `Access` value `'token'`; 401 + `WWW-Authenticate: Bearer realm="cl-cms-mcp"`; before the body parser. | R12 |
| D12 | Per-instance limits keyed by owner email; `MCP_RATE_MAX=120`, `MCP_WRITE_RATE_MAX=30`. | R13 |
| D13 | `@modelcontextprotocol/sdk` pinned at `1.32.2`, low-level `Server`, never `McpServer.registerTool`. | R11 |
| D14 | `createMcpServer(registry, ctx)` per POST, closed on `res` `close`. | R11 |
| D15 | `/api/mcp` everywhere; one openapi `post`; `MCP_ENABLED`; no resources capability; test list; docs. | R12, R14 |
| A1 | Word segments via a reusable reference resolver; storage unchanged. | R15 |
| A3 | Result URLs always absolute (`PUBLIC_API_BASE`, else request origin). | R16 |
| T-1 | Ticket design rule 1: tools live with their feature, `src/features/mcp/` imports no feature. | R1 |
| T-2 | Naming `<domain>_<verb>[_<noun>]`, snake_case, no dots; names are public API (rename = add + deprecate). | contract |
| T-3 | AppError -> MCP tool error with `isError: true, {code, message}`. | R6 |

## R1. Registry placement and dependency direction

`src/features/mcp/` is a new feature folder (it needs an `index.ts`: the architecture scenario "every folder under
src/features has an index.ts"). It defines `ToolModule`/`ToolDefinition` and a registry, and imports **no feature**;
its ports (`resolvePrincipal`, `logger`) are supplied by `buildCms`. Feature modules (`library`, `languages`) import
the **types** from the public `@/features/mcp` index, which the architecture check allows (only deeper paths are
violations). The dependency is feature -> mcp, never mcp -> feature, and no feature imports another's tools.
`buildCms` builds the registry first, then `mcp.register(libraryTools(...))` and `mcp.register(languagesTools(...))`,
the way it mounts routers. `Cms` gains `mcp: McpRegistry`; `createApp` is split into `createAppWithCms` (returns
`{ app, cms }`, used by the test context to reach `cms.mcp`) and `createApp` (unchanged signature).

## R2. Token principal and the removed-owner check (D7, D3)

`createBearerStrategy` (`mcp-tokens.strategy.ts`) already refuses a token whose owner is not on the allowlist
(`findAllowlisted` undefined -> `deny`) and caps the role with `lowerRole(owner.role, TOKEN_ROLE[permission])`
(`edit` -> `user`, `upload` -> `contributor`). Removing a user also deletes their tokens (`usersModule.onRemoved` ->
`mcpTokens.deleteByOwner`). So "removed owner's token refused" **already holds**, twice. What is missing: the strategy
returns only a `CurrentUser`, not the **token id** and **permission** the tool context needs (logging, `requires`).
Decision: add `createTokenPrincipalResolver({ repository, findAllowlisted })` to `mcp-tokens`
(`headers -> { tokenId, permission, user } | null`) and rebuild `createBearerStrategy` on top of it so the two cannot
drift; the existing mcp-tokens scenarios keep passing unchanged. `buildCms` passes the resolver to the registry as a
port. `requires` maps: `read` = any principal; `upload` = permission `upload` or `edit`; `edit` = permission `edit`
**and** effective role in `EDITOR_ROLES` (an owner demoted to contributor loses write at once, because the role is read
on every call). Tokens never reach tools through the REST auth provider: bearer-by-REST stays as is.

## R3. JSON Schema generation (D8)

`package.json` has `zod ^4.6.5`, which ships `z.toJSONSchema`. Decision: use it, no dependency. Inputs use
`{ io: "input" }` so schemas with `.transform` (the REST `gloss` and `ipa`: `'' -> null`) and `z.coerce` convert;
`unrepresentable: "any"` is not used for inputs, so a schema that cannot be converted fails loudly: a registry
scenario converts every registered tool's schemas at registration (a tool that cannot be described cannot be
registered). Outputs use `{ io: "output" }`. Zod `.strict()` becomes `additionalProperties: false`, which is what
the REST schemas want. Zod's own metadata (`.describe`) provides the per-field text the model reads.

## R4. Service surface the tools need

`phonicsModule` and `libraryModule` return routers only; the services are closed over. Tools must call services,
never routes (design rule 2), so each module gains an additive `services` field in its return value, and the media
objects with it: phonics `{ service, media }`, library `{ read, snapshots, syllables, sentences, syllableMedia,
sentenceMedia }`. No behaviour change; `buildCms` passes them to `libraryTools({ phonics, library, snapshots })`
(the ticket's argument names: `phonics` = phonics services, `library` = read + text-asset services, `snapshots` =
snapshots service). Phonics service methods take `base` (public audio origin): tools pass `publicApiBase ?? ''`
(Assumption A3).

## R5. Identifying an asset by id or key; the registry

`library_assets` (id = the asset's own id, `key`, `assetType`, `languageCode`, `retiredAt`) gives the type of any id,
so `library_get_asset { id }` needs no `type`. Today the repository has `findAsset(id)` only. A key lookup needs
`findAssetByKey(key)` (live rows only, retired keys stay reserved but are not found) added to `LibraryRepository`
on the mock and Postgres with a contract scenario. A key is globally unique because it starts with the language
code (`<lang>.<type>.<slug>`), but the registry table's own unique constraint is the authority (data-model.md).
The resolver in the tools layer turns `{ id } | { key }` into `{ id, type, languageCode }` and then dispatches to
the adapter of that type.

## R6. Error mapping (T-3)

REST codes come from `AppError.code`. Mapping to tool errors: `VALIDATION_ERROR`, `BAD_REQUEST`,
`UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE` -> `VALIDATION`; `NOT_FOUND` -> `NOT_FOUND`; `CONFLICT` and coded
conflicts (`CodedConflictError`) -> `CONFLICT`; `REFERENCED` -> `REFERENCED` (with `usages`); `FORBIDDEN`,
`UNAUTHENTICATED` -> `FORBIDDEN`; anything else (including non-`AppError`) -> `INTERNAL`, a fixed message, and the
cause logged at `error` level with the tool name and token id. `INTERNAL` is not one of the ticket's five codes:
without it an unexpected failure could not be a well-formed tool error (Assumption A6). Messages: REST messages are
kept and a `hint` sentence is appended per code ("Call library_get_asset_usages to see where it is used", "Dry-run
again", "Fix `items[3].segments[1]` and retry"): the hint table lives in the registry, not in the tools.

## R7. Upsert transaction, plan hash and conflicts (D2)

Transactions today are **per repository, per row**: each `insert`/`update`/`delete` on `PhonicsRepository` and
`TextAssetRepository` opens its own transaction and calls the registry writer inside it. A batch of up to 500 items
is therefore **not** atomic by composing today's methods. Decision (revised by R18): a shared `UnitOfWork` and narrow
batch write methods that take its transaction handle, composed by the `UpsertAssetsWorkflow` class (research R18), in
one transaction with the registry writes. The mock uses the same boundary (`atomic`/`MockUnit` undo, as the existing
mock writes) and Postgres one `db.transaction` (language row locked first, rows by sorted id, as the existing lock
order), with repository contract scenarios (success; typed failure at item *n*; a rolled-back unit leaves nothing) and
workflow scenarios (rollback of the whole upsert, registry rows included). One call has one `type`, so the workflow's
steps touch one asset table plus its sound/segment table and the registry: this is why the ticket's "one `type` per
call" keeps the apply tractable.
References inside a call (word segments, grapheme sounds) must exist **before** the call, which is why the import
order is phonemes, graphemes, words (so an unresolved reference is a conflict, never an in-batch dependency).

`planHash` = SHA-256 hex of canonical JSON (sorted keys, the repo's `fingerprint` helper) of
`{ language, type, created: [normalised items], changed: [{ key, before, after }], unchanged: [keys], conflicts }`,
where `before` carries the stored fields of each changed row including its `updatedAt`. A dry run computes it; an apply
recomputes it from the current library and compares with `expectedPlanHash`: any relevant library change since the dry
run changes the hash (a row changed, appeared or vanished), so the compare is the "library changed" check. Without
`expectedPlanHash` the apply is still safe: the transaction itself fails on a unique violation (CONFLICT) and a
conflict-bearing plan is refused (D2). The hash is not a secret and not an authorisation.

## R8. Audio and images through MCP (D4)

REST streams a multipart upload to a temp file and hands `UploadedFile { path, size, mimeType, head }` to
`media.putSoundAudio`/`putWordAudio`/`putAudio`/`putGraphemeImage`, which check type, emptiness and (audio) the
content signature. MCP has no multipart, so the tools decode base64 (rejecting invalid base64 and a decoded size over
`mediaLimits.media`, default 5 MB, **before** allocating the full buffer: the encoded length bounds the decoded one),
write it to a temp file under `mediaLimits.tempRoot`, build the `UploadedFile`, call the same media function, and
always remove the file (`finally`). The same checks, error codes and fingerprints as REST follow without duplicating
them. CLT-128's transport must allow a request body of about 7 MB for the largest call (5 MB -> 6.7 MB base64); noted
in the contract for that ticket. Audio belongs to a **sound** for a grapheme (`soundId` required), to the asset itself
for word, syllable and sentence; a phoneme has no audio. Images exist for graphemes only.

## R9. Languages tool and write logging

`languages_list` calls the languages service list (the same data as `GET /api/languages`); `languagesTools(deps)` is
exported from the languages feature's `index.ts`, registered in `buildCms`. Write logging: the registry takes a
`logger` and logs `{ event: "mcp.tool.write", tool, tokenId, assetIds, ok }` after each `edit` tool (success or
failure); handlers return `assetIds` through a `ctx.touched(ids)` callback so logging does not parse results. The
logger's redaction (`crmcp_` tokens, long token-shaped runs) applies; the owner's email is not logged (CLT-145 may
add it to the audit log).

## R10. Contract test: catalogue and scenarios

`docs/mcp-tools.md` has one `### \`tool_name\`` heading per tool with a fixed field list. The contract scenario
(`src/features/mcp/__tests__/mcp.contract.feature`) builds the app (mock repositories), reads `cms.mcp.tools()`, and
checks per tool: a catalogue heading, a matching `requires` and annotations line, and at least one scenario tagged
`@tool:<name>` in any `src/**/__tests__/*.mcp.feature` file. It also checks the reverse (catalogue entries with no
registered tool). Tags are matched by scanning feature files (jest-cucumber ignores tags at run time, so they only
serve this check). The catalogue's names and annotations are compared **after** registration, so each tool task adds its
entry and scenarios in its own commit: the test passes with zero tools and fails the moment a tool lands without them.

## R11. Transport and SDK (D1, D9, D13, D14)

`@modelcontextprotocol/sdk` pinned at `1.32.2` is the one new dependency (constitution dependency justification: the MCP wire
protocol, `initialize` handshake and JSON-RPC framing are the standard, and hand-rolling them would be the larger
risk; the POC server `Curious-Learning-Deploy/server/mcp.ts` uses the same package and the same stateless transport,
and is read for reference only, not copied). Its `dependencies` (npm registry, 1.29.0): `ajv`, `ajv-formats`, `zod`
(`^3.25 || ^4.0`, so it shares our zod 4), `zod-to-json-schema`, `cors`, `express` (`^5.2.1`, already ours),
`express-rate-limit`, `hono`, `@hono/node-server`, `jose`, `raw-body`, `content-type`, `cross-spawn`, `eventsource`,
`eventsource-parser`, `pkce-challenge`, `json-schema-typed`. Most serve the SDK's client, OAuth and SSE parts we do not
use; they enter `package-lock.json` and the production image. T006 re-reads the real list from the installed
package, records the count in the commit body, and runs `npm audit --omit=dev`; if the audit reports a high finding in
that tree the task stops and reports it.

Design: the **low-level `Server`**, not `McpServer`. `setRequestHandler(ListToolsRequestSchema)` returns
`registry.listTools(ctx)` (JSON Schemas already computed at registration, R3). `setRequestHandler(CallToolRequestSchema)`
delegates to `registry.callTool(ctx, name, args)`. `McpServer.registerTool` is rejected: it validates input against the
tool schema before our permission check (a hidden tool's shape could leak through its validation error) and replaces
our VALIDATION `details` with its own text. Capabilities: `{ tools: { listChanged: false } }`; no `resources` (CLT-131
adds it). A result is `{ structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }] }`;
a ToolError sets `isError: true` and carries `{ code, message, details }` as its `structuredContent`.

Stateless: `new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`, POST only,
so no session store, no SSE, safe behind several instances. `createMcpServer(registry, ctx)` builds one `Server` and one
transport per POST (the ctx holds the token principal and must not outlive the request) and closes both on `res`
`close`. The SDK itself answers 406 when `Accept` lacks `application/json, text/event-stream`; the scenario pins it.
A JSON-RPC batch (array body) is refused by us with 400 and JSON-RPC `-32600` before the transport, so a batch cannot
multiply the per-request cost or the write-rate charge.

## R12. Hosting, mount and auth guard (D10, D11, D15)

The VM Caddy forwards only `/api/*` and `/health/*` to the API, so the endpoint is `/api/mcp`, mounted in `buildCms` as a
`Mount` with `jsonLimit: '8mb'` (5 MB audio is about 6.7 MB base64, plus JSON-RPC framing). `app.ts` already parses
bodies **after** the access guard for mounts with their own limit and skips the global 100 kB parser for those paths, so
an oversize body is read only for an authenticated caller; over the limit, the existing error handler already maps
`entity.too.large` to 413 `PAYLOAD_TOO_LARGE` in the envelope. `Access` gains `'token'` next to `public | signed-in |
session`. `guardsFor('token')` calls `registry.authenticate(req.headers)`; the REST `requireAuth` is not used, so
session cookies are never read. A refused request is a standard-envelope 401 with `WWW-Authenticate: Bearer
realm="cl-cms-mcp"`; the ctx goes into `res.locals`. Order is guard, then (limit) body parser, then the router, which
answers 405 for a non-POST: no token -> 401, valid token + GET -> 405.

`MCP_ENABLED` is read in `src/config/env.ts`: default true unless `NODE_ENV=production`, where an unset value fails env
validation (a deliberate decision, like `ALLOW_MOCK_AUTH`). When false the router answers 404 (the mount stays so the
openapi contract test still sees it). `docs/openapi.yaml` documents one `post` on `/api/mcp`; the existing contract test
compares mounts with the document and must keep passing, including for the new `'token'` access value (verify what the
test asserts about security for each access value; if it only knows `signed-in`/`session`, extending it for `'token'` is
part of T007).

## R13. Rate limits (D5 replaced, D12)

`createRateLimiter` is per process, in memory, fixed window (its own comment says so). On several instances the real
limit is multiplied by the instance count; accepted for now (no shared store, no new dependency; the existing per-IP
`/api` limiter also still applies). The key is the **token owner's email, lowercased**, so a user cannot multiply the
budget by minting tokens; `tokenId` stays in the logs. The limiter's `key` takes only `req`, so the key function reads
the ctx from `req.res?.locals` (Express sets `req.res`); the guard runs first, so the ctx is always there. Two buckets,
two limiter instances (60 s windows): `MCP_RATE_MAX` (120) on every POST, and `MCP_WRITE_RATE_MAX` (30) charged only for
a `tools/call` whose tool has `requires` other than `read`, after body parse and before the transport (the tool name
comes from the parsed JSON-RPC body; an unknown name is charged as a write so probing is not free). Both set the same
`RateLimit-*` headers, so the later one wins on a request charged to both; the 429 `Retry-After` is the one of the bucket
that refused. A scenario pins this behaviour.

## R14. Docs and OpenAPI

`docs/mcp-tools.md` gets "Connect a client" (a Claude Code `claude mcp add --transport http` command and a Claude
Desktop `mcpServers` entry with `Authorization: Bearer crmcp_...` against `<api origin>/api/mcp`, where to mint a token)
and "Add a tool module" (folder `src/features/<feature>/mcp/`, `<feature>.tools.ts` exporting `<feature>Tools(deps):
ToolModule`, `defineTool`, naming, `requires`, annotations, `ctx.touched`, one `mcp.register(...)` line in `buildCms`,
catalogue entry, `@tool:<name>` scenario, the contract test). Tools are not listed in OpenAPI.

## R15. Reference resolver (A1)

Word segments today are `sound_id` rows (`word_segments.sound_id`); storage is unchanged. The adapter-level
`segments` input becomes a `ReferenceForm[]` resolved by `library.references.ts`: a registry keyed by asset type, each
entry a list of `{ name, accepts(value), resolve(ctx, value, language) }` forms. Word `segments` register: sound id
(passes through), grapheme id, grapheme text, and `{ grapheme, phoneme }`. Resolution outcomes are `resolved(id)`,
`ambiguous(candidates)` (a grapheme with several sounds and no phoneme: VALIDATION listing its phonemes, naming the
segment index) or `unresolved(reason)`. Grapheme `sounds` (phoneme by label or id) and syllable and sentence references
use the same module. A scenario registers a made-up reference form in a test and shows the generic tools accept it
with no new tool, column or schema change.

## R16. Absolute URLs (A3)

REST builds `publicAudioUrl` from `publicBaseOf(req, publicApiBase)`. The HTTP layer calls the same function on the
`/api/mcp` request and passes it into `authenticate(headers, { publicBase })`, so the ctx carries the origin and every
adapter passes `ctx.publicBase` where REST passes `base`. Registry-level tests set it explicitly. A result URL is never
relative.

## R17. Segment storage: input-only, not morph columns (A1)

**Decision (user, 2026-11-09)**: word segments stay stored as `word_segments.sound_id`. Polymorphism lives only in the
input, through the R15 resolver. Storage uses only what Drizzle models natively: plain typed columns, indexes,
`check()` constraints and explicit joins. We do not use Laravel-style morph columns (`<prefix>_model` +
`<prefix>_model_id`) or hand-built morph relations. The project-wide rule of no database foreign keys (009 FR-009) still
holds: reference rules such as "a sound cannot be deleted while a word uses it" live in atomic repository outcomes
(`'in-use'`, `'missing'`) and behave the same on the mock and on Postgres.

**Where the uniform CRUD comes from.** Every asset type follows one code path because each type registers its
reference forms in the resolver (FR-013a). That is an application-layer feature and works with any storage, so morph
columns would not add it. All they add is that a new target type needs no migration.

| | Input-only (chosen) | Exclusive arc (fallback) | Morph columns (rejected) |
|---|---|---|---|
| Migration now | none | one column + CHECK | column pair + backfill of `sound_id` rows |
| Migration per new target type | none, if it resolves to a sound | column + index + CHECK update | none |
| Reference rules (in-use, missing, cascade) in mock + Postgres | one typed column, one index lookup | one branch per column | a `(model, id)` branch per target type, in both repositories |
| Database guarantee of a single target | n/a | CHECK `num_nonnulls(...) = 1` | none; a stray type string is accepted |
| Reads | one join | LEFT JOIN per column | one query per type, or UNION / CASE |
| Can store an unresolved grapheme | no | yes | yes |
| Ambiguity left to readers (`apps.compile`, FTM export, UI) | none | grapheme rows only | every kind |
| Drizzle typing and support | native | native | hand-built; the id column's target is untyped |

**Morph columns, pros**: no migration when a target type is added; one table shape; generic eager loading (one
`whereIn` per type). They suit open-ended "attach to anything" data.

**Morph columns, cons here**: without foreign keys, integrity already depends on repository rules. Morph columns make
each of those rules branch on a type string, in the mock and in Postgres, and the database can no longer reject a bad
type the way a CHECK rejects a bad arc. Reads get multi-way joins with no Drizzle support, and Drizzle cannot type
which table the id belongs to. The type string becomes stored API that is hard to rename. They also weaken the rule
that a segment is a sound, which is what the game plays: every reader must handle every kind, and a grapheme with
several sounds stays ambiguous until someone resolves it.

**If storage ever has to hold segments that are not sounds**: use an exclusive arc. Nullable `sound_id` and
`grapheme_id`, each indexed, and `check('word_segments_one_target', sql\`num_nonnulls(sound_id, grapheme_id) = 1\`)`
(CHECK constraints are already used, for example in `0007_publishing`). The repositories enforce the reference rules
per column, as they do for `sound_id` today. This needs a separate ticket with a real use case (for example, a
grapheme whose phoneme is not yet known when the word is entered).

**Batching**: whatever the storage, resolution runs on write and is batched: one query per reference form per batch,
never one per segment.

## R18. Workflow classes, no repository side-effects, no triggers (2026-11-09 rule)

**Rule** (set by the user for this API): no database triggers and no model or repository side-effects. An operation
that writes several models in order lives in an explicit, self-documenting **workflow class**: the class owns the
transaction, lists its steps by name and in order, and each step says what it does to which model. A repository method
writes **only its own table** and accepts the workflow's transaction handle. Workflow classes may later run as jobs or
queue consumers, so their inputs and results are plain data.

**Decision for this ticket**: the upsert apply is `UpsertAssetsWorkflow` in `src/features/library/mcp/` (plan.md
"Workflow class"); the repositories get narrow batch methods (`insertMany`/`updateMany` per table, grapheme sounds and
word segments as their own methods), a shared `UnitOfWork` (`src/shared/data/`) supplies the transaction on mock and
Postgres, and registry entries are written by the workflow's `writeRegistryEntries` step through the existing
`AssetRegistryWriter`. The earlier plan's `PhonicsRepository.applyBatch` and `TextAssetRepository.applyBatch`, which
wrote registry rows inside, are dropped. Dry run, `planHash`, all-or-nothing (D2) and the 500-item cap are unchanged.
Cross-feature access stays through ports wired in `buildCms`, so the workflow imports no other feature.

**Known debt, not refactored here**: the single-row methods added by CLT-121 (`PhonicsRepository` and
`TextAssetRepository` insert/update/delete, and `LibraryRepository` writes) call the registry writer inside their own
transactions (`registry.register`/`touch` in `phonics.repository.*.ts`, `library.textassets.*.ts`). That conflicts
with this rule. This ticket leaves them unchanged (REST behaviour and its contract scenarios stay as they are) and
adds nothing in that style; a follow-up should move those registry writes into workflow classes.

## R19. The apply replans in its transaction, under locks (review fix, CLT-155)

**Problem**: the plan was computed and `expectedPlanHash` checked before the transaction opened; inside it only the
references were re-resolved and the language row locked `FOR SHARE`. A REST edit to a matched asset between the check and
the write was silently overwritten by a patch built from the stale plan, and two applies for one language could both pass
the check. `expectedPlanHash` was optional, so an apply without a dry run was also possible (security LOW).

**Decision**: `UpsertAssetsWorkflow` gets a first step, `lockAndReplan`, inside the unit of work.
1. `UnitOfWork.run({ language, lock: 'try' })` serialises applies per language: on Postgres
   `pg_try_advisory_xact_lock(hashtext('library-upsert:<language>'))` with a bound parameter, on the mock a per-language
   flag over the keyed language lock; a busy language is refused at once, never queued (see "Pool trade-off"). It is taken
   before any other lock, so lock order is the same everywhere (advisory, then asset rows in id order, then the language row FOR SHARE).
2. The batch is planned once to find the matched ids; `adapter.lockExisting` locks those rows `FOR UPDATE` through the
   unit (`PhonicsRepository.lockAssets`, `TextAssetRepository.lockMany`; ids sorted, one lock order). Matched graphemes are
   locked, which also covers their sounds (sound writes lock the grapheme first).
3. The batch is planned again; the plan hash is compared with `expectedPlanHash`; a difference is `CONFLICT` and nothing is
   written. The writes use this in-transaction plan, never the dry-run-time one.
4. `expectedPlanHash` is required when `dryRun` is false (VALIDATION otherwise).

**Why replan after locking instead of reading the rows through the transaction**: the planner reads through the same
services the dry run uses (one code path, so the hashes are comparable). A plain read is not blocked by `FOR UPDATE`
and, once the rows are locked, sees their final committed state; the lock is what stops a REST write landing after the
read. A row that appeared, vanished or changed between the first plan and the lock gives another hash. Referenced
sounds and phonemes are not locked by the plan (they are `FOR SHARE`-locked by the writes, which refuse with CONFLICT
when one is gone).

**Mock**: no row locks; the language lock serialises units and the replan runs inside `atomic`, which is the observable
behaviour the scenarios check. **Cost**: two plans per apply (reads only); the dry run is unchanged and takes no lock.

**Pool trade-off (re-review fix)**: an apply needs two pool connections at once: its transaction, and the plain-service
reads of the two plans in `lockAndReplan` (they run on the pool, not on the transaction). With a blocking advisory lock,
applies for one language queued inside their transactions, each pinning a connection while idle in transaction; with
`PG_POOL_MAX=5` three or more of them left the holder's plan reads waiting for a connection that never came free until
`connectTimeoutMs` (10 s), stalling all REST traffic. N applies on N different languages do the same once N reaches the
pool size. Reading the plan through the transaction would need one connection per apply but would fork the planner from the
dry run's code path (R19 above), so it is not done. Instead:
1. **An in-process gate before the transaction** (`createApplyGate`, `src/features/library/mcp/library.upsert.gate.ts`,
   built once in `buildCms`): only `MCP_UPSERT_CONCURRENCY` (default 1) applies run at once; the others wait in arrival
   order holding no connection and no lock, at most 15 s, then get `CONFLICT` ("Another library import is running; try
   again shortly"). Dry runs are not gated. Start-up refuses `2 x MCP_UPSERT_CONCURRENCY >= PG_POOL_MAX` (Postgres mode)
   and warns below `2 x MCP_UPSERT_CONCURRENCY + 2` (CLT-163).
2. **A try-lock across instances**: `pg_try_advisory_xact_lock` returns false when another instance imports the same
   language; the transaction rolls back at once and the apply gets `CONFLICT` ("An import for <language> is already running;
   try again shortly"). Waiters never hold a connection.
3. `lockAndReplan` and the row locks are unchanged: the isolation reasoning above holds.
The cost is throughput: one import at a time per instance (a 500-item apply takes about a second), and a retry on busy.
Clients (models) are told to retry a CONFLICT from busy; the hash check still refuses a stale plan on the retry.

**Known limitation: REST edits waiting on locked rows (CLT-163, option (b))**: the gate bounds the applies, not the REST
requests that wait on an apply's row locks. Between `lockExisting` and the end of step 2, the replan and the reference
check read on the pool. Each REST edit of a row the apply locked `FOR UPDATE` holds a connection while it waits; if such
edits take every connection the applies' transactions do not hold (`PG_POOL_MAX - 1` of them with one apply running: 2
at `PG_POOL_MAX=3`), the apply's next read waits for a connection until `PG_POOL_CONNECT_TIMEOUT_MS` (10 s by default)
and fails. The apply's transaction rolls back (nothing written, its locks released), the waiting edits then go through,
and the client gets `INTERNAL` ("The tool failed unexpectedly. Try once more…"); the server logs `mcp tool failed` with
a "Failed query" on one of the replan's reads. It heals itself and no data is lost; the retry needs a new dry run when
those edits changed the rows. Checked on Postgres with a pool of 3: two REST edits of a locked word made the apply fail
after the test pool's 5 s connect timeout; it wrote nothing, and both edits answered 200. The start-up warning below
`2 x MCP_UPSERT_CONCURRENCY + 2` flags the pools where the fewest such edits are enough.
**Option (a), not taken**: reading the replan through the apply's own connection would remove the second connection,
but the planner's reads go through four services on the pool: each asset type's `existing()` (five adapters),
`listAssets` for the registry, `phonics.listGraphemes` for the language's sounds, and the reference resolver, which step 2
uses too. Passing the transaction into all of them, for Postgres and the mocks, is far more than a small change, and it
forks the planner from the dry run's code path (above).

## Alternatives considered

- **Tools in `src/features/mcp/`**: rejected by the ticket (design rule 1); MCP core would import every feature.
- **A dependency such as `zod-to-json-schema`**: unnecessary on Zod 4.
- **Composing existing per-row repository methods for the apply**: not atomic; rejected (R7).
- **`applyBatch` on each repository, writing registry rows inside**: hides a multi-table write inside one repository
  method; rejected by the workflow-class rule (R18).
- **A database trigger to maintain registry rows**: rejected by the no-triggers rule (R18).
- **A hash of the whole library**: would refuse unrelated edits; the plan hash covers only the rows the batch touches.
- **Partial apply with conflicts reported**: rejected by D2.
- **`McpServer.registerTool` driven from `registry.tools()`**: simpler, but validates before permission and reshapes
  VALIDATION errors; rejected (R11).
- **Stateful sessions, SSE or a separate Cloud Run / VM service**: only needed for server-initiated messages; adds a
  session store and an infra change; rejected (R11, R12).
- **A shared rate-limit store (Redis)**: a new dependency and service for a handful of users; rejected for now (R13).
- **Rate limit keyed by token id**: a user could multiply their budget by minting tokens; keyed by owner (R13).
- **Mounting at `/mcp`**: unreachable through the VM Caddy; rejected (R12).
- **Calling REST routes from handlers**: rejected by design rule 2; also loses typed results.
- **Morph columns for word segments (`segment_model` + `segment_model_id`)**: every reference rule branches on a type
  string, there's no CHECK guarantee and no Drizzle support; rejected (R17). The exclusive arc is the fallback if non-sound segments are ever stored.
