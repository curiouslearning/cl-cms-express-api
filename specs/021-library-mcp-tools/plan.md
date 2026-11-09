# Implementation Plan: Language library MCP tools

**Branch**: `021-library-mcp-tools` | **Date**: 2026-11-09 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155)

**Input**: [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/mcp-tool-registry-contract.md](contracts/mcp-tool-registry-contract.md),
[contracts/library-mcp-tools-contract.md](contracts/library-mcp-tools-contract.md); builds on
`specs/019-language-library` (CLT-121) and `src/features/mcp-tokens`.

## Summary

A new feature folder `src/features/mcp/` holds the registry contract (`ToolModule`, `ToolDefinition`, `register`,
permission-filtered `listTools`, `callTool` with validation, error mapping and write logging, `authenticate` through a
principal port) and imports no feature. `mcp-tokens` gains a principal resolver (token id, permission, user) that the
bearer strategy is rebuilt on. The library feature gains `src/features/library/mcp/` with `libraryTools(deps)`, tool
schemas reusing the REST validation schemas, and one adapter per asset type; the languages feature gains
`languages_list`. `buildCms` registers the modules like routers. The generic tools dispatch on `type` to adapters; the
upsert plans in memory (dry run, `planHash`) and applies through new per-repository `applyBatch` methods that run one
transaction with the registry writes. No endpoint, no transport, no migration, no REST change.

## Technical Context

**Language/Version**: TypeScript on Node.js >= 22 (ES modules). **Dependencies**: Zod 4 (`z.toJSONSchema`),
Express 5, Drizzle on `pg`; `node:crypto`; **no new dependency**.
**Storage**: unchanged (PostgreSQL 16 or in-memory mocks); audio and images in the object store via the existing media services.
**Testing**: Jest + jest-cucumber. MCP scenarios drive `cms.mcp.callTool` over the real wired app (`*.mcp.api.steps.ts`,
so `npm run test:db` runs them on Postgres too); registry scenarios are service-level with fakes. `npm run test:coverage`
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
| V Persistence | Only repository methods are added (`findAssetByKey`, `applyBatch` x2): mock and Postgres, contract-tested, transactional with the registry. No migration. |
| VII Simplicity | One registry, one definition shape, one adapter interface; no transport. |
| VIII Revertable | 20 tasks, one commit each, each leaving the gates green; the catalogue/contract test is wired in T005 so tool tasks add their entry in the same commit. |

## Project Structure

```text
specs/021-library-mcp-tools/        spec, plan, research, data-model, contracts/, quickstart, tasks

src/features/mcp/                   (new; imports no feature)
  index.ts                          defineTool, createMcpRegistry, types
  mcp.registry.ts                   ToolModule/ToolDefinition/ToolContext/ToolError, register, listTools, callTool, authenticate
  mcp.errors.ts                     AppError -> ToolError mapping and next-step hints
  mcp.schema.ts                     z.toJSONSchema wrapper (io input/output), name and annotation rules
  __tests__/                        mcp.registry.service.feature, mcp.errors.service.feature, mcp.contract.feature (+ steps)

src/features/mcp-tokens/            (changed)  mcp-tokens.principal.ts: createTokenPrincipalResolver; strategy rebuilt on it; index export

src/features/library/mcp/           (new)
  library.tools.ts                  libraryTools(deps): ToolModule
  library.tool-schemas.ts           tool input/output schemas, built from *.validation.ts and the adapters
  library.tool-support.ts           AssetRef resolver (id|key), base64 + temp-file helper, write logging helper
  library.upsert.ts                 planner (dry run, planHash), apply
  asset-types/                      adapter.ts (interface) + grapheme.ts phoneme.ts word.ts syllable.ts sentence.ts
src/features/library/               (changed)  index.ts exposes `services`; findAssetByKey; applyBatch on text assets
src/features/phonics/               (changed)  index.ts exposes `services`; applyBatch on PhonicsRepository (mock + postgres)
src/features/languages/mcp/         (new)      languages.tools.ts: languagesTools(deps) with languages_list; index export
src/app.ts                          (changed)  mcp registry built; Cms.mcp; mcp.register(libraryTools, languagesTools);
                                               createAppWithCms (createApp unchanged)
test/support/                       (changed)  test-app.ts exposes `mcp`; mcp-steps.ts (token + call + assert steps)
docs/mcp-tools.md                   (new)      the tool catalogue + "adding a tool" guide
```

## Wiring (ports)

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
2. **Reads (T006-T009)**: services exposed, `findAssetByKey`, tools skeleton, summary/list/get/usages, snapshots, `languages_list`.
3. **CRUD (T010-T013)**: adapters and `library_create/update/delete_asset`, grapheme and word adapters (segments),
   grapheme sound tools, `library_create_snapshot`.
4. **Media (T014-T015)**: audio and image tools.
5. **Upsert (T016-T018)**: repository `applyBatch`, planner and dry run, apply with hash check and rollback.
6. **Hardening (T019-T020)**: authorization matrix and write log across tools, final gates.

## Risks

- **Atomic apply needs new repository methods on two repositories** (R7). It is the largest task (T016); it mirrors
  the existing registry-inside-transaction pattern and is covered by contract scenarios on mock and Postgres,
  including whole-batch rollback. If the Postgres lock order is wrong, deadlocks appear under concurrent REST edits:
  take the language row, then rows by sorted id, as phonics already does.
- **Word segments are sound ids, not graphemes** (A1): needs confirmation before T011.
- **A catalogue/contract test that scans files** can be brittle: keep the format minimal and the failure messages
  naming the tool and the missing piece.
- **CLT-128 will adopt this contract later**: the registry contract file is the hand-off; changes to it after merge
  are CLT-128's to coordinate.
- **Base64 size**: bounded before decoding (R8); the 7 MB transport limit is CLT-128's.
- **Hidden coupling to REST messages**: tool errors reuse REST messages; a message change changes tool text only (hint table is separate).
