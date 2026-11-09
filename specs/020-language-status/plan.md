# Implementation Plan: Language status

**Branch**: `020-language-status` | **Date**: 2026-11-09 | **Spec**: [spec.md](spec.md)

**Input**: [spec.md](spec.md) (CLT-122), [research.md](research.md), [contracts/language-status-contract.md](contracts/language-status-contract.md);
builds on `specs/009-phonics`, `specs/019-language-library`.

## Summary

A reusable state machine in `src/shared/state-machine/` (no knowledge of languages) plus a Drizzle `statusColumn` helper.
The languages feature defines its machine in `languages.status.ts`, gains `status`, `script`, `direction` columns (one
expand-only migration 0021), `allowedTransitions` and `counts` on the resource, a status filter on the list, `POST /:code/status`
and `POST /:code/seed-from-template`. Counts and seeding are ports wired in `src/app.ts`: a grouped live-row count from the
library registry and a `seedFromTemplate(from, to)` that writes words through the phonics service and sentences through
the library service. Manifests refuse a retired language for new language manifests.

## Technical Context

TypeScript on Node >= 22, Express 5, Zod 4, Drizzle on `pg`; no new dependency. PostgreSQL 16 or mocks (`DATA_SOURCE`).
Tests: Jest + jest-cucumber + supertest; `npm test` (mocks), `npm run test:db`, `npm run test:coverage` >= 80%.
Gates run in Docker (`node:22-bookworm-slim`), `test:db` with its throwaway Postgres.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-driven | State machine is shared infrastructure with no feature logic; languages, phonics, library, manifests reach each other only through `index.ts` exports and ports wired in `src/app.ts`; the architecture feature still passes | PASS |
| II. Strict types | `S extends string` generic, `$type<S>()` column, `LanguageRecord` from the table, Zod inferred inputs; no `any` | PASS |
| III. BDD test-first | Each task writes `.feature` scenarios first (machine unit, repository contract on mock and Postgres, service, API) and sees them fail | PASS |
| IV. Validated boundaries | `status` query and body, `script`, `direction` validated by Zod; strict bodies | PASS |
| V. Typed persistence | `statusColumn` + Drizzle columns; generated migration with down; expand-only; no FK; counts by a Drizzle grouped query | PASS |
| VI. Green build | typecheck, lint, test:coverage, test:db, build at every task commit | PASS |
| VII. Simplicity | One varchar column, no table, no new dependency, one-row-at-a-time seeding through existing services | PASS |
| VIII. Atomic commits | 11 tasks, one commit each, green on its own | PASS |

### Complexity Tracking

| Item | Why | Simpler alternative rejected |
|---|---|---|
| Generic state machine module | Contract requires a reusable building block | per-feature `if` chains |
| Compare-and-set `setStatus` | no lost update when two editors change status | read-then-write |
| Counts and seeding ports | features may not import each other's internals | direct imports (architecture test fails) |

## Project Structure

```text
specs/020-language-status/  spec.md plan.md research.md tasks.md, contracts/language-status-contract.md, checklists/requirements.md

src/shared/state-machine/
  index.ts                  re-exports
  state-machine.ts          defineStateMachine<S>({ states, transitions }) -> { states, can, next, assertTransition, schema }
  state-machine.error.ts    InvalidTransitionError (CodedConflictError 409, INVALID_TRANSITION, details { from, to, allowed })
  state-machine.router.ts   stateMachineRouter(machine) -> Router with GET /_states -> machine.describe()
  state-machine.column.ts   statusColumn(name, machine, defaultState) -> varchar(name, {length: 32}).$type<S>().notNull().default(defaultState)
  __tests__/state-machine.feature + .steps.ts   (Gherkin, language-agnostic: uses an invented "order" machine)

src/features/languages/
  languages.status.ts       languageStatus machine, LanguageStatus, LANGUAGE_SCRIPTS, LANGUAGE_DIRECTIONS
  languages.schema.ts       + status (statusColumn), script, direction
  languages.repository.ts   + LanguagePatch script/direction; setStatus(code, expected, next)
  languages.service.ts      status filter on list, create as draft, patch script/direction, changeStatus, seedFromTemplate, counts, delete message
  languages.routes.ts       GET /_states (before /:code), GET ?status=, POST /:code/status, POST /:code/seed-from-template
  languages.validation.ts   strict create, status query (comma list), status body, script/direction enums
  languages.types.ts        Language + status, allowedTransitions, script, direction, counts

src/features/library/       LibraryRepository.countLive(codes?); LibraryModule.liveCounts; templateSentences port (index.ts)
src/features/phonics/       templateWords port (index.ts)
src/features/manifests/     refuse a retired language on create / langCode change
src/workflows/seed-language-from-template.ts  SeedLanguageFromTemplate: assertTargetInSetup, copyWords, copySentences (each step names the models it writes)
src/app.ts                  wires liveCounts and the seed workflow into languagesModule
drizzle/0021_language-status.sql (+ meta), drizzle/down/0021_language-status.sql
docs/openapi.yaml
```

## State machine design

```ts
export interface StateMachine<S extends string> {
  readonly states: readonly S[];
  readonly initial: S;
  can(from: S, to: S): boolean;
  next(from: S): S[];                                   // allowed targets, in declared order
  assertTransition(from: S, to: S, subject: string): void; // unknown state: ZodError (400); not allowed: InvalidTransitionError (409)
  describe(): StateMachineDescription<S>;               // { initial, states[{value,label,pickable}], transitions[{from,to,label,confirm?}] }
  readonly schema: z.ZodEnum<...>;                      // z.enum(states)
}
export function defineStateMachine<S extends string>(def: {
  states: readonly S[];
  transitions: Record<S, readonly S[]>;
  initial?: S;                                          // default: first state
  stateMeta?: Partial<Record<S, { label: string; pickable?: boolean }>>;   // defaults: label = value, pickable = true
  transitionMeta?: Partial<Record<`${S}->${S}`, { label: string; confirm?: string }>>; // default label = target value
}): StateMachine<S>;
```

`assertTransition` first parses `from` and `to` with `schema`, so an unknown state is a `ZodError` (the error handler answers 400
`VALIDATION_ERROR`), then throws `InvalidTransitionError` for a move the table refuses. `InvalidTransitionError` extends
`CodedConflictError` (409, `INVALID_TRANSITION`, message `Cannot change <subject> from <from> to <to>`, details `{ from, to, allowed: next(from) }`).
`stateMachineRouter(machine)` returns a Router with `GET /_states`; a model mounts it with `router.use(stateMachineRouter(machine))`
before its `/:code` routes. The contract test (`contract.feature`) inspects only a router's own routes, so languages registers the same
handler directly with `router.get(STATES_PATH, stateMachineHandler(languageStatus))` (both exported). The languages machine carries the labels, `pickable` flags (retired false), `initial: 'draft'` and the
retire confirm text of the contract addendum.

Definition-time checks: every state has an entry; every target is a declared state; `states` is non-empty and unique.
Languages: `states: ['draft','active','retired']`, `transitions: { draft: ['active','retired'], active: ['draft','retired'], retired: ['active'] }`.
The helper `statusColumn` lives in the same module and takes only the machine's type, so the languages schema reads
`status: statusColumn('status', languageStatus, 'active')`.

## Data model

`languages` adds: `status varchar(32) not null default 'active'`, `script varchar(32) not null default 'Latin'`,
`direction varchar(3) not null default 'ltr'`. Migration `0021_language-status.sql` (generated with
`npm run db:generate -- --name language-status`) and `drizzle/down/0021_language-status.sql` (three `DROP COLUMN`,
guards for the three columns, per docs/migrations.md). Fixtures keep every existing language `active`; db seed unchanged apart from the new fields.

## Ports (wired in src/app.ts)

- `liveCounts(codes?: string[]): Promise<Map<string, { graphemes; phonemes; words; sentences }>>`: library registry, one grouped query.
- `seedFromTemplate(to: string): Promise<{ words: number; sentences: number }>`: `SeedLanguageFromTemplate.run('en', to)`, a workflow class in `src/workflows/` composed in `src/app.ts` from the phonics `templateWords` and library `templateSentences` ports and a language lookup (research D5a).
- Manifests reads status from the languages repository it already receives.

## Test strategy

Gherkin first, Red before Green: state machine feature (independent); languages repository contract (mock and `test:db`) for the new
columns and `setStatus`; library repository contract for `countLive`; service features with fakes; API features for the endpoints (list filter, create draft,
strict bodies, status, seed, delete message, manifests). The contract test (`src/shared/http/__tests__/contract.feature`) and the migration round-trip in `test:db` cover openapi and the down.
