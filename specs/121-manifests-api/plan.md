# Implementation Plan: Manifests in the API

**Branch**: `121-manifests-api` | **Date**: 2026-12-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/121-manifests-api/spec.md`, planned on **George's decisions of 16 Dec 2026**
on its questions Q0 to Q11 (every recommendation, plus the rollback warning of Q7 and the #118 note of Q8).
`research.md` R15 records what reversing a decision would cost. On 17 Dec 2026 George decided to generate the tasks
and build without waiting for Tinsley's confirmation of the two items in the spec's "For Tinsley to confirm".

## Summary

A new feature `src/features/game-manifests` stores manifests (`game_manifests`) and their ordered games with a pinned
content item per tier (`game_manifest_entries`). A start-up step makes each language's manifest from today's app list,
pinned to the versions today's rule picks, so the next Publish is byte-identical. The language apps builder, which
every Publish, preview, asset set, Home and requirements read already goes through, switches from "newest of every
slot" to "the language manifest's entries and pins". The Apps tab routes and `language_apps_*` tools become adapters
over the manifest and keep the old override rows in step so the previous image still works. Content items refuse to
delete pinned versions. Revisions record which manifest version made each language file, and after a rollback the
preview warns, app by app, that publishing will send the manifests' current pins again. The v2 files keep their
shape and `schemaVersion` 2; the parent app contract goes to 1.2 (wording only).

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5, Zod 4

**Primary Dependencies**: Drizzle ORM on `pg`, drizzle-kit; no new dependency

**Storage**: PostgreSQL 16: two new tables and one nullable column (`data-model.md`); in-memory mocks

**Testing**: Jest + jest-cucumber (service, repository contract on mock and Postgres, API through supertest), contract
test against `docs/openapi.yaml`, migration round-trip in `test:db`, developer-spec samples test

**Target Platform**: the API container on the test VM; production later (#122: production holds every manifest)

**Project Type**: web service (REST + MCP)

**Performance Goals**: Publish and preview within about 1.5× today's time; one manifest read under 1 s (SC-007)

**Constraints**: expand/contract (previous image works on the new schema); no change to published file shape; nothing
a token does reaches apps before a signed-in Publish (R-05)

**Scale/Scope**: tens of languages, hundreds of games, at most 500 entries per manifest

## Constitution Check

| Principle | How | Status |
|---|---|---|
| I. Feature-driven | `src/features/game-manifests/` with `index.ts` (`gameManifestsModule(deps)`); content-items, language-apps, revisions and languages reach it only through ports wired in `src/app.ts`; architecture test | Pass |
| II. Strict types | Records `$inferSelect` in `game-manifests.repository.ts`; public types in `game-manifests.types.ts`; inputs `z.infer`; `AppProblem` extended as a union member | Pass |
| III. BDD, test-first | Service, repository contract (mock + Postgres) and API features written first and seen red; the change-over equality scenario; no code removed (the old builder path stays for the change-over and "available") | Pass |
| IV. Validated boundaries | Zod for params, query and bodies; new `AppError` codes listed in OpenAPI (contract test) | Pass |
| V. Typed persistence | One migration `0036` with a guarded down; expand only; contract later (#124/#45) | Pass |
| VI. Green build | Full gates at every task commit (fast mode only if the user asks) | Pass |
| VII. Simplicity | No new dependency; one seam function for #122 (`publishedManifestOf`); no history table (Q8 A) | Pass |
| VIII. Atomic commits | One commit per task; spec artifacts committed first as `docs(121-manifests-api): …` | Pass |

Re-checked after Phase 1: still passes; deviations recorded under Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/121-manifests-api/
├── spec.md              # for George and Tinsley (plain language, open questions)
├── plan.md              # this file
├── research.md          # decisions R1–R16
├── data-model.md        # tables, column, views, migration
├── quickstart.md        # how to prove it
├── contracts/
│   ├── rest-api.md      # new and changed REST routes
│   └── mcp-tools.md     # new and changed MCP tools
└── checklists/requirements.md
```

### Source Code (repository root)

```text
src/features/game-manifests/                       # new
  index.ts                     # gameManifestsModule(deps): Router; ensureLanguageManifests; ports; table exports
  game-manifests.routes.ts     # /api/game-manifests
  game-manifests.service.ts    # rules: version, pins, entries, order, delete; publishedManifestOf (seam for #122)
  game-manifests.adopt.ts      # start-up change-over (research R7)
  game-manifests.repository.ts / .mock.ts / .postgres.ts / .fixtures.ts
  game-manifests.schema.ts     # gameManifestsTable, gameManifestEntriesTable
  game-manifests.validation.ts / .types.ts
  mcp/game-manifests.tools.ts, game-manifests.tool-schemas.ts
  __tests__/ (service, repository contract + mock + db steps, api, adopt, expand.db, mcp)
src/features/language-apps/    # assemble from a manifest; overrides service becomes an adapter (R4, R8)
src/features/content-items/    # pinnedBy port: delete refusal, superseded rule, pinnedBy field (R9)
src/features/revisions/        # revisions.manifests column and field (R10)
src/features/languages/        # onCreated port: empty language manifest
src/shared/data/repositories.ts, src/shared/db/schema.ts, src/shared/db/seed.ts, src/shared/db/copy/copy-plan.ts
src/app.ts                     # mount row, ports, startCms step, MCP registration
drizzle/0036_game-manifests.sql, drizzle/down/0036_game-manifests.sql
docs/openapi.yaml, docs/mcp-tools.md, docs/game-developer-spec/{parent-app-contract,game-developer-spec}.md
docs/specs/{PRD,DEVSPEC,TESTSPEC}.md   # UISPEC unchanged (web screens are #123/#124)
```

**Structure Decision**: one new feature folder, following the `widgets` layout of `CLAUDE.md`; changes elsewhere go
through ports so the architecture test keeps passing.

## Design

### Seam with #122 (states and promote)

- This change: no `state`. Publish reads `publishedManifestOf(code)` = the language manifest, for active languages.
- #122 adds `game_manifests.state` (defaulted so existing language manifests publish), the promote/demote routes, the
  cross-check gate, R-28's revision, and changes only `publishedManifestOf` and the Publish-side filter. It also decides
  how token edits land in Development (#83), what a QA device reads, and adds pin-moving MCP tools (Q9). The audit
  events for publish, promote and demote are #63.
- What #122 must not need to change here: the entries table, the pins, the change-over, the adapters.

### Seam with #124 (Apps tab and tools)

- This change (Q3 A): the Apps tab routes and tools are adapters over the language manifest, same shapes, overrides
  kept in step (R8).
- #124: the web Apps tab reads the manifest (or links to the Manifests page), decides editable versus read-only for the
  routes and tools, and drops `language_app_overrides` plus the dual write (contract step, with a guarded down).

### Seam with #45

- #45 is rewritten to remove the old `manifests` and `publishing` features, tables and channels; nothing of them is
  reused (research R1). It may also move `/api/game-manifests` to `/api/manifests` (Q10).

### Order of work (for `/speckit-tasks`, after agreement)

1. Migration `0036` + down; schema; repository interface, mock, Postgres, contract scenarios; registry and seed.
2. Service: create/read/list, fields, entries add/remove/enable/title, order, pins, version check; fixtures.
3. Change-over (`adopt`) with the equality scenarios; `startCms`; languages `onCreated`/`deleteDependents`.
4. REST routes + OpenAPI + contract test; MCP read tools.
5. Builder from manifests (Publish, preview, assets, activity library, Home, requirements tools); revisions column;
   the preview's rollback warning (research R16).
6. Apps tab adapters and tools; overrides kept in step; previous-image scenario.
7. Content items: pinned refusal, superseded rule, `pinnedBy`.
8. Content copy plan.
9. Documents: parent app contract 1.2, game developer spec, `docs/mcp-tools.md`, then PRD (R-19, R-28, R-29, R-30,
   R-32, R-33, R-38, R-40, R-44, R-50 changed; R-52, R-53 new; traceability), DEVSPEC (a new section for
   game-manifests, and 8.2, 16, 21, 22, 24, 25, 28.5, 30, 32, 33, 33.1, 35), TESTSPEC (a new section, counts).

Expected size: about 34 to 40 tasks (two more for the rollback warning: its service and API scenarios, and its
line in the documents). Suggested pull requests: steps 1–4 (foundation, about 15 tasks), 5–8 (switch, about 15), with step 9 split so each pull request updates the living documents for what it adds (constitution) and
the developer-facing documents land with the second. All into `develop` before the next `develop` into `main`.

### Risks (engineering)

- Byte equality of the change-over depends on the same collation and tie rules; the equality scenario runs on
  generated data, not only fixtures.
- The dual write (R8) can drift if a later change writes manifests without it; a single repository method owns both
  writes for language manifests.
- #113 is changing MCP tool docs and counts at the same time; merge one at a time and recount.
- New envelope error codes must be listed in OpenAPI or the contract test fails (DEVSPEC 7.2).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Removing an entry answers 200 with the manifest, not 204 | The editor needs the new manifest version for the next change (stale-version check) | 204 forces a second read on every remove |
| Dual write to `language_app_overrides` during the expand phase | The previous image must keep publishing the same games, titles and order (constitution V) | Not writing it makes a deploy rollback publish stale choices |
| Two "manifest" features exist side by side | The old one is held for removal by #45 after cutover | Reusing it breaks the old routes and expand/contract (research R1) |
