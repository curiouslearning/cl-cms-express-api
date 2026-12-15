# Implementation Plan: Requirements rules, their missing tests, and the language asset set rule

**Branch**: `issue-72` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/072-requirements-rules/spec.md` (Git Issue #72)

## Summary

Mostly tests and texts. The requirements feature (`src/features/requirements/`) gets the two test layers it lacks: a
repository contract that the in-memory store and Postgres both pass, and an API feature that calls its 18 operations
through HTTP on both. Its three routes that skip the scope check (read the list, read a version, activate) call the
check the other six already use, so an unknown game or book gets the same 404 everywhere. The `language_apps_set_state`
tool's texts and `docs/mcp-tools.md` say what a removed app really does. `docs/language-asset-sets.md` and R-28 say the
asset set's rule as the code applies it. The activation rule and the asset set's rule stay as built, by decision
(research R1, R2).

## Technical Context

**Language/Version**: TypeScript 6 (strict), Node 22

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM, `@modelcontextprotocol/sdk` (existing); no new dependency

**Storage**: PostgreSQL 16, unchanged: `engine_requirement_versions`, `requirement_activations`; no migration (head
`0033_ui_texts`)

**Testing**: Jest with `jest-cucumber`: repository contract on the in-memory store (`npm test`) and Postgres
(`npm run test:db`); API scenarios on both; service scenarios on fakes; the MCP feature for the tool text

**Target Platform**: the CMS API container (Linux)

**Project Type**: web service (REST and MCP)

**Performance Goals**: none new

**Constraints**: no change to published files, the web app, infra or the OpenAPI document's shapes

**Scale/Scope**: 18 operations; one service change of a few lines; two tool texts and three documents

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-driven architecture | Changes stay inside `requirements` (service, tests) and `language-apps` (its MCP texts). No new cross-feature import. ✅ |
| II. Strict types | No new types; the contract uses `RequirementsRepository` and its records. ✅ |
| III. BDD, test-first | Adds the two missing layers: `requirements.repository.feature` (mock and Postgres) and `requirements.api.feature` (mocks and Postgres). The scope check's scenarios (service level) and the tool text's step fail first. Tasks that only add tests prove each scenario by breaking the code on purpose (research R7). Service-level scenarios exist as `requirements.lists`, `.check` and `.package` features, not under the name `requirements.service.feature`; not renamed here (spec, Out of scope). ✅ |
| IV. Validated boundaries | Unchanged: params and bodies are parsed with Zod before the service; the new 404s are `NotFoundError`. ✅ |
| V. Typed persistence | No schema change, no migration; the contract holds the Postgres store to the mock's answers. ✅ |
| VI. Green build gate | Full gates at every task commit, documents included, one after another (Principle VIII; research R10). No fast mode. ✅ |
| VII. Simplicity | Reuses `ensureScope`, `bindApiFeature`, the shared HTTP steps and the contract pattern of the library's registry. No new dependency. ✅ |
| VIII. Atomic task commits | Five tasks for the code, tests and texts, then one per living document (PRD, DEVSPEC, TESTSPEC), each one commit with its `[X]`. ✅ |

Post-design re-check: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/072-requirements-rules/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── contracts/
│   └── requirements-routes.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

No `data-model.md`: nothing stored changes (research R9).

### Source Code (repository root)

```text
src/features/requirements/
├── requirements.service.ts                       scope check in get, version, activate (T002)
└── __tests__/
    ├── requirements.repository.feature           contract (T001)
    ├── requirements.repository.contract.ts       its steps, taking a store factory (T001)
    ├── requirements.repository.steps.ts          bound to the in-memory store (T001)
    ├── requirements.repository.db.steps.ts       bound to Postgres (T001)
    ├── requirements.lists.feature, .steps.ts     the scope check's service scenarios (T002)
    ├── requirements.api.feature                  the 18 operations through HTTP (T003)
    └── requirements.api.steps.ts                 bindApiFeature (T003)
test/support/api-steps.ts                         only if a step is missing (T003)
src/features/language-apps/mcp/
├── language-apps.tools.ts                        set_state description (T004)
└── language-apps.tool-schemas.ts                 the state field's text (T004)
src/features/language-apps/__tests__/language-apps.write.mcp.feature   description step (T004)
docs/mcp-tools.md                                 set_state entry (T004)
docs/language-asset-sets.md                       the rule (T005)
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md        living documents (T006, T007, T008)
```

**Structure Decision**: no new feature folder; the work belongs to `requirements` and `language-apps`.

## Living documents

| Document | Change | Task |
|---|---|---|
| `PRD.md` | R-28's wording: the set is what the published apps' rules match and what live content documents point at. No new id | T006 |
| `DEVSPEC.md` | 20.1: the 404s of the read, version and activate rows; 20.2: every route checks the game and book first; 22: content points at letters, words and sounds only, a sound adds its letter, syllables, phonemes and sentences come only from rules | T007 |
| `TESTSPEC.md` | 19: the two new features and the counts; 39: R-26's row; 41: the two requirements gaps removed; 1 and 42: the counts and the pass count of the last gates | T008 |
| `UISPEC.md` | unchanged: no page the API serves changes | none |

## The choices not taken (2026-12-10)

Bernhard kept both rules. Either other choice can be its own issue; this is what it would take.

- **Activation** (later admin saves activate themselves while nothing is active): one more task after T002 in
  `requirements.service.ts` (`activateIfFirst`), its scenarios in `requirements.lists.feature` (the scenario "A save on
  top of a ZIP's version that nobody activated waits for an admin" turns around), and DEVSPEC 20.2 in T007.
- **Asset set** (only content of apps Publish ships): T005 becomes a code task in `language-assets` with its rule for
  unlinked gameplay apps and books, its scenarios change, DEVSPEC 22 and the developer spec's 8.4 change, and the
  published files' `assets` get smaller.

## Complexity Tracking

| Item | Why | Simpler alternative rejected because |
|---|---|---|
| T001 and T003 can't fail first | They add tests for code that already works. Each new scenario is proven by breaking the code on purpose, seeing it fail, and undoing it (research R7). | Committing a failing test first is forbidden (Principle III). |
| A PRD task the work brief didn't plan | R-28's short wording ("the library items its published apps need") is on the side the issue asks to align. | Leaving it would keep the disagreement the issue asks to remove. |
