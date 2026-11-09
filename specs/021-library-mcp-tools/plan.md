# Implementation Plan: MCP server core + language library MCP tools

**Branch**: `021-library-mcp-tools` | **Date**: 2026-11-09 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/mcp-tool-registry-contract.md](contracts/mcp-tool-registry-contract.md),
[contracts/library-mcp-tools-contract.md](contracts/library-mcp-tools-contract.md); builds on
`specs/019-language-library` (CLT-121) and `src/features/mcp-tokens`.

## Summary

A new feature folder `src/features/mcp/` holds the registry contract (`ToolModule`, `ToolDefinition`, `register`,
permission-filtered `listTools`, `callTool` with validation, error mapping and write logging, `authenticate` through a
principal port) and imports no feature, **and** the HTTP layer (CLT-128 folded in): a stateless Streamable HTTP endpoint
`POST /api/mcp` in the same process, a new `'token'` access guard, a per-request low-level SDK `Server`
(`@modelcontextprotocol/sdk`), two per-owner rate-limit buckets, `MCP_ENABLED` and the rate env vars, one openapi `post`,
and the docs "Connect a client" and "Add a tool module". `mcp-tokens` gains a principal resolver (token id, permission, user) that the
bearer strategy is rebuilt on. The library feature gains `src/features/library/mcp/` with `libraryTools(deps)`, tool
schemas reusing the REST validation schemas, and one adapter per asset type; the languages feature gains
`languages_list`. `buildCms` registers the modules like routers and mounts the endpoint. The generic tools dispatch on `type` to adapters; the
upsert plans in memory (dry run, `planHash`) and applies through an `UpsertAssetsWorkflow` class that owns one
transaction and runs named steps in order, each calling narrow batch methods that write only their own table
(no repository writes another table or the registry as a side-effect: research R18). References inside items go through a reusable reference resolver (A1). No
migration, no REST change; the only OpenAPI change is the single `/api/mcp` `post`.

## Technical Context

**Language/Version**: TypeScript on Node.js >= 22 (ES modules). **Dependencies**: Zod 4 (`z.toJSONSchema`),
Express 5, Drizzle on `pg`; `node:crypto`; **one new dependency: `@modelcontextprotocol/sdk` pinned at `1.32.2`** (research R11).
**Storage**: unchanged (PostgreSQL 16 or in-memory mocks); audio and images in the object store via the existing media services.
**Testing**: Jest + jest-cucumber. MCP scenarios drive `cms.mcp.callTool` over the real wired app (`*.mcp.api.steps.ts`,
so `npm run test:db` runs them on Postgres too); HTTP scenarios (`mcp.http.api.feature`) use `supertest` against
`/api/mcp`; registry scenarios are service-level with fakes. `npm run test:coverage`
>= 80%.
**Project Type**: REST API service. **Scale**: batches of up to 500 items in a library of a few thousand assets.
**Constraints**: constitution I (no cross-feature internals; `mcp` imports no feature), II (no `any`), III (scenarios
first), IV (all input through Zod), V (repository ports with mock and Postgres, contract scenarios), VIII (one
commit per task).

## Constitution Check

| Principle | How this plan complies |
|---|---|
| I Feature-driven | `src/features/mcp/` has an `index.ts`; it imports no feature (scenario, T001). Tools live in their feature (`library/mcp/`, `languages/mcp/`) and import only `@/features/mcp`'s public index. Cross-feature needs (phonics services into library tools) are passed by `buildCms` as deps. |
| II Types | Handlers typed through `defineTool<I, O>`; the registry erases types behind it, no `any`. Inputs are `z.infer` of reused REST schemas; records are the existing `*Record` types. |
| III BDD | Each task writes `*.mcp.feature` scenarios first (red), committed with the code; mock (`npm test`) and Postgres (`npm run test:db`). Repository additions get contract scenarios that both implementations pass. |
| IV Boundaries | Every tool input is parsed by its Zod schema before the handler; tool errors are typed `ToolError`s mapped from `AppError`; internals never leak (`INTERNAL`). |
| V Persistence | Only repository methods are added (`findAssetByKey` and narrow per-table batch writes that take the unit-of-work handle, no side-effects) plus a shared `UnitOfWork`: mock and Postgres, contract-tested. The registry is written by the workflow, not by a repository. No migration. |
| VII Simplicity | One registry, one definition shape, one adapter interface, one reference resolver; stateless transport (no session store); per-instance in-memory limits; one new dependency, justified in research R11. |
| VIII Revertable | 28 tasks, one commit each, each leaving the gates green; the catalogue/contract test is wired in T005 so tool tasks add their entry in the same commit. |

## Project Structure

```text
specs/021-library-mcp-tools/        spec, plan, research, data-model, contracts/, quickstart, tasks

src/features/mcp/                   (new; imports no feature)
  index.ts                          defineTool, createMcpRegistry, types
  mcp.registry.ts                   ToolModule/ToolDefinition/ToolContext/ToolError, register, listTools, callTool, authenticate
  mcp.errors.ts                     AppError -> ToolError mapping and next-step hints
  mcp.schema.ts                     z.toJSONSchema wrapper (io input/output), name and annotation rules
  mcp.server.ts                     createMcpServer(registry, ctx): low-level SDK Server + stateless transport, result mapping
  mcp.http.ts                       router (POST only, batch refusal, 405), token guard, body-limit wiring, rate limiters
  __tests__/                        mcp.registry.service.feature, mcp.errors.service.feature, mcp.contract.feature,
                                    mcp.http.api.feature (+ steps)

src/features/mcp-tokens/            (changed)  mcp-tokens.principal.ts: createTokenPrincipalResolver; strategy rebuilt on it; index export

src/features/library/mcp/           (new)
  library.tools.ts                  libraryTools(deps): ToolModule
  library.tool-schemas.ts           tool input/output schemas, built from *.validation.ts and the adapters
  library.tool-support.ts           AssetRef resolver (id|key), base64 + temp-file helper, write logging helper
  library.references.ts             reusable reference resolver: per-type reference forms (A1)
  library.upsert.ts                 planner (dry run, planHash)
  library.upsert.workflow.ts        UpsertAssetsWorkflow: the apply (see "Workflow class")
  asset-types/                      adapter.ts (interface) + grapheme.ts phoneme.ts word.ts syllable.ts sentence.ts
src/features/library/               (changed)  index.ts exposes `services`; findAssetByKey; insertMany/updateMany on text assets
src/features/phonics/               (changed)  index.ts exposes `services`; narrow batch writes on PhonicsRepository (mock + postgres)
src/shared/data/                    (changed)  UnitOfWork port + mock and Postgres implementations
src/features/languages/mcp/         (new)      languages.tools.ts: languagesTools(deps) with languages_list; index export
src/app.ts                          (changed)  `Access` gains 'token' + guard; /api/mcp mount (jsonLimit 8mb, MCP_ENABLED);
                                               mcp registry built; Cms.mcp; mcp.register(libraryTools, languagesTools);
                                               createAppWithCms (createApp unchanged)
src/config/env.ts, app-options.ts   (changed)  MCP_ENABLED, MCP_RATE_MAX, MCP_WRITE_RATE_MAX; env.README.md, .env.example
docs/openapi.yaml                   (changed)  one post on /api/mcp
package.json, package-lock.json     (changed)  @modelcontextprotocol/sdk 1.32.2 (pinned)
test/support/                       (changed)  test-app.ts exposes `mcp`; mcp-steps.ts (token + call + assert steps)
docs/mcp-tools.md                   (new)      the tool catalogue + "Connect a client" + "Add a tool module"
```

## Wiring (ports)

- `buildCms` (endpoint): the `/api/mcp` mount (`access: 'token'`, `jsonLimit: '8mb'`) is built from the registry and
  `McpConfig`; the guard's `publicBase` comes from `publicBaseOf(req, publicApiBase)`.
- `buildCms`: `const mcp = createMcpRegistry({ resolvePrincipal: createTokenPrincipalResolver({ repository:
  repos.mcpTokens, findAllowlisted }), logger })`; after the library, phonics and languages modules are built:
  `mcp.register(libraryTools({ phonics: phonics.services, library: library.services, snapshots:
  library.services.snapshots, languageExists, objects, mediaLimits, publicApiBase, logger }))` and
  `mcp.register(languagesTools({ ... }))`. `Cms` returns `{ mounts, auth, mcp }`.
- The library tool module never imports phonics: phonics' services arrive as the `phonics` dep, typed by a
  structural interface declared in `library/mcp/` (the same pattern as `AssetSource`); `src/app.ts` is the only place
  that knows both.
- Adapters own the phonics-versus-library difference: grapheme, phoneme and word adapters call the `phonics` dep;
  syllable and sentence adapters call the library's text-asset services and repositories.

## Phases

1. **Registry contract and wiring (T001-T005)**: registry, errors, principal resolver, `buildCms` wiring and test
   support, catalogue and contract test (so every later task adds its entry).
2. **MCP server (T006-T013)**: SDK dependency and config, `'token'` access and guard, per-request server, the
   `/api/mcp` mount (body limit, `MCP_ENABLED`, 405, batch refusal), rate limits, openapi entry, HTTP Gherkin set, docs
   ("Connect a client", "Add a tool module").
3. **Reads (T014-T017)**: services exposed, `findAssetByKey`, tools skeleton, summary/list/get/usages, snapshots, `languages_list`.
4. **CRUD (T018-T021)**: adapters, reference resolver, `library_create/update/delete_asset`, grapheme and word adapters
   (segments), grapheme sound tools, `library_create_snapshot`.
5. **Media (T022-T023)**: audio and image tools.
6. **Upsert (T024-T026)**: narrow batch writes + `UnitOfWork`, planner and dry run, `UpsertAssetsWorkflow` with hash check and rollback.
7. **Hardening (T027-T028)**: authorization matrix, write log and rate limits across tools, final gates.

## Risks

- **Atomic apply spans several tables and two features' repositories** (R7, R18). It is the largest task (T024 + T026);
  the workflow owns the transaction through a shared `UnitOfWork`, and every step is covered by scenarios on mock and
  Postgres, including whole-workflow rollback. If the Postgres lock order is wrong, deadlocks appear under concurrent
  REST edits: take the language row, then rows by sorted id, as phonics already does.
- **Word segments are sound ids, not graphemes** (A1): resolved by the reference resolver; storage unchanged.
- **SDK dependency tree** (R11): large transitive set (ajv, hono, jose, cors, express-rate-limit, ...), mostly unused
  client/OAuth/SSE parts; T006 audits it and stops on a high finding. The SDK must work with Express 5 and zod 4 (it
  declares both); T008 proves it with a real round trip.
- **Per-instance rate limits** are multiplied by the instance count (R13); accepted, no shared store.
- **Mount order**: the guard must run before the 8 MB parser, and the write bucket after it; T007, T010 and T012 pin both.
- **A catalogue/contract test that scans files** can be brittle: keep the format minimal and the failure messages
  naming the tool and the missing piece.
- **Later feature tickets build on this contract**: the registry contract file is the hand-off; changes to it after
  merge must be coordinated with every ticket blocked by CLT-155.
- **Base64 size**: bounded before decoding (R8); the transport allows 8 MB (FR-031).
- **Hidden coupling to REST messages**: tool errors reuse REST messages; a message change changes tool text only (hint table is separate).

## Workflow class (R18)

`UpsertAssetsWorkflow` lives in **`src/features/library/mcp/library.upsert.workflow.ts`** (next to the tools and the
planner that use it, not in `src/features/mcp/`, which imports no feature). `buildCms` constructs it with ports only:
the `UnitOfWork`, the phonics batch writers (passed as a port, never imported), the text-asset batch writers, the
registry writer and a logger. It exposes one public method, `apply(language, type, plan)`, which opens the unit of work
and runs these steps in order; each step is a method whose doc comment names the model it writes:

1. `resolveReferences`: batched, one query per reference kind (phoneme labels, grapheme ids/text, sound ids): reads only.
2. `writeAssets`: inserts/updates the asset rows of the call's one `type` (phonemes, graphemes, words, syllables or
   sentences) with that type's batch methods: its own table only.
3. `writeSoundsAndSegments`: grapheme sounds (`insertGraphemeSounds`) or word segments (`insertWordSegments`): the sound
   and segment tables only; skipped for the other types.
4. `writeRegistryEntries`: `register` for each created asset and `touch` for each changed one through the registry
   writer, inside the same unit: the registry table only.
5. `collectTouched`: returns the affected asset ids for the write log (no write).

A failure in any step rejects `run`, so the unit undoes every write of steps 2-4. Nothing outside this class writes
more than one model during an upsert; reading the class is reading the whole operation. A workflow keeps its inputs
and outputs plain data so it can later run as a job or from a queue.
