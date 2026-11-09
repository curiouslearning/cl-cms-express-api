# Research: Language library MCP tools

**Jira**: [CLT-155](https://curiouslearning.atlassian.net/browse/CLT-155). Decisions D1-D8 come from the
orchestrator's task and the ticket (and its design rules 1-7); R-entries are this spec's technical findings from the
code at `b93158f` (which includes CLT-121).

## Ticket and orchestrator decisions

| ID | Decision | Where it lands |
|---|---|---|
| D1 | CLT-128 has not started, so build the registry contract here (no transport, endpoint or SDK). | R1, `contracts/mcp-tool-registry-contract.md` |
| D2 | Upsert apply is all-or-nothing on conflicts. | R7 |
| D3 | `upload` tokens: read tools only. | R2 |
| D4 | Base64 in the call, 5 MB decoded; images as REST; no upload URLs. | R8 |
| D5 | No MCP write rate limit here. | deferred to CLT-128 |
| D6 | `languages_list` created in `src/features/languages/mcp/`. | R9 |
| D7 | Removed-owner refusal: reuse the strategy, add a resolver. | R2 |
| D8 | Zod 4 native `toJSONSchema`. | R3 |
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
is therefore **not** atomic by composing today's methods. Decision: add one bulk method to each repository, run in a
single transaction with the registry writes: `PhonicsRepository.applyBatch(language, ops)` (graphemes with their
sounds, phonemes, words with their segments) and `TextAssetRepository.applyBatch(language, ops)` (syllables, sentences),
mock (`atomic`/`MockUnit` undo, as the existing mock writes) and Postgres (one `db.transaction`, language row locked
first, rows by sorted id, as the existing lock order), with repository contract scenarios (success; rollback of the
whole batch when item *n* fails; registry rows commit or roll back with it). One call has one `type`, so one
repository, so one transaction: this is why the ticket's "one `type` per call" makes the transactional apply feasible.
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

## Alternatives considered

- **Tools in `src/features/mcp/`**: rejected by the ticket (design rule 1); MCP core would import every feature.
- **A dependency such as `zod-to-json-schema`**: unnecessary on Zod 4.
- **Composing existing per-row repository methods for the apply**: not atomic; rejected (R7).
- **A hash of the whole library**: would refuse unrelated edits; the plan hash covers only the rows the batch touches.
- **Partial apply with conflicts reported**: rejected by D2.
- **Calling REST routes from handlers**: rejected by design rule 2; also loses typed results.
