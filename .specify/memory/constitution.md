<!--
Sync Impact Report
==================
Version change: 1.0.0 → 1.1.0
Bump rationale: MINOR. A new principle (VIII) is added and the Development Workflow section is
  materially expanded (autonomous specify → implement flow, QA verification pass, commit rules).
  No principle is removed or redefined; III and VI are clarified to stay consistent with VIII.
Modified principles:
  - III. Behaviour-Driven, Test-First Development: clarified that Red is observed inside a task
    before its commit; a failing scenario is never committed (consistency with VIII).
  - VI. Green Build Gate: gate now also applies to every task commit (cross-reference to VIII).
Added principles:
  - VIII. Atomic, Revertable Task Commits
Added sections: none (Development Workflow & Quality Gates rewritten and expanded)
Removed sections: none
Workflow changes:
  - Agents run specify → clarify → plan → tasks → analyze → implement without a human review stop.
  - Agents still stop and ask on a real spec gap, contradiction or unsettled product decision.
  - Reviewability: per-task commits, independent QA verification pass, human review of the
    branch/PR before merge.
Templates requiring updates:
  - .specify/templates/tasks-template.md ✅ updated (one commit per task, tests bundled with the
    code they cover, checkpoints are agent self-checks, tests mandatory per Principle III)
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/spec-template.md ✅ no change needed
  - .specify/templates/checklist-template.md ✅ no change needed
  - CLAUDE.md ✅ updated (Workflow note)
Follow-up TODOs:
  - .claude/skills/speckit-implement/SKILL.md step 2 still asks the user before implementing when
    checklists have unchecked items, and does not describe per-task commits. Skills are not
    synced by /speckit-constitution; this constitution prevails where they conflict.
-->

# cl-cms-api Constitution

## Core Principles

### I. Feature-Driven Architecture

Code is organised by business capability, not by technical layer.

- Every capability lives in `src/features/<feature>/` and owns its routes, validation,
  service (business rules), repository (data access), ORM schema, types and tests.
- Each feature exposes a single composition function from its `index.ts`
  (e.g. `learnersModule(db)`); `src/app.ts` only mounts feature routers and shared middleware.
- Features MUST NOT import another feature's internals. Cross-feature use goes through the
  other feature's public `index.ts` export.
- Cross-cutting infrastructure (DB client, HTTP errors, config) lives in `src/shared/` or
  `src/config/` and MUST NOT contain feature-specific business logic.
- Layering inside a feature is one-directional: routes → service → repository → schema.
  Routes never touch the database; services never touch `req`/`res`.

**Rationale**: a feature can be understood, tested, changed or deleted as one folder, and
spec-kit specs map one-to-one onto feature folders.

### II. Strict Type Safety (NON-NEGOTIABLE)

- `tsconfig.json` MUST keep `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`,
  `noUnusedLocals` and `noUnusedParameters` enabled. These flags MUST NOT be relaxed.
- `any` is forbidden (`@typescript-eslint/no-explicit-any: error`). Use `unknown` and narrow.
- `@ts-ignore` / `@ts-expect-error` / non-null assertions require an inline justification
  comment and reviewer approval.
- Types for persisted data MUST be inferred from the ORM schema (`$inferSelect`/`$inferInsert`);
  types for request input MUST be inferred from the validation schema (`z.infer`).
  Hand-duplicated shapes of the same data are not allowed.
- `npm run typecheck` and `npm run lint` (typescript-eslint `strictTypeChecked`) MUST pass.

**Rationale**: the compiler is the first and cheapest test; single-source types prevent drift
between the database, the API contract and the code.

### III. Behaviour-Driven, Test-First Development (NON-NEGOTIABLE)

- Every behaviour is specified as a Gherkin `.feature` file (Feature / Scenario /
  Given-When-Then) in the feature's `__tests__/` folder, with step definitions in a sibling
  `*.steps.ts` file executed by Jest via `jest-cucumber`.
- Scenarios are written from the acceptance scenarios in the spec **before** implementation,
  are seen to fail, and then made to pass (Red → Green → Refactor). Red is observed locally
  inside the task; a task's scenarios are committed together with the code that makes them
  pass, never on their own in a failing state (Principle VIII).
- Each feature MUST have:
  - API-level scenarios (`<feature>.api.feature`) exercising the real Express app through
    `supertest` against a fresh, migrated in-memory database;
  - service-level scenarios (`<feature>.service.feature`) for business rules, using
    injected fakes for repositories, clocks and ID generators.
- Tests MUST be deterministic and isolated: no shared state between scenarios, no network,
  no real clock or randomness in assertions.
- Global coverage MUST stay at or above 80% (branches, functions, lines, statements).

**Rationale**: Gherkin keeps tests readable by non-developers and traceable to spec-kit
acceptance criteria; testing through the HTTP boundary verifies the contract clients rely on.

### IV. Validated Boundaries & Consistent Errors

- All external input (body, params, query, headers, environment variables) MUST be parsed with
  a Zod schema before use. Unvalidated `req.body` MUST NOT reach a service.
- Configuration is loaded once via `loadEnv()` and fails fast on invalid values.
- Errors are raised as typed `AppError` subclasses and translated only by the central
  `errorHandler` into the envelope `{ "error": { "code", "message", "details?" } }`.
- Status codes follow HTTP semantics: 400 validation/malformed input, 404 not found,
  409 conflict, 500 unexpected. Internal details and stack traces MUST NOT leak in responses.
- Routes follow REST conventions: plural nouns under `/api/<feature>`, `201` on create,
  `204` on delete with empty body.

**Rationale**: a single, predictable contract for success and failure makes clients simple and
keeps security-sensitive details server-side.

### V. Typed Persistence via ORM

- Persistence uses **Drizzle ORM**. Each feature declares its tables in `<feature>.schema.ts`;
  `src/shared/db/schema.ts` re-exports them for the client and `drizzle-kit`.
- Schema changes MUST ship as generated, committed migrations (`npm run db:generate`);
  editing an applied migration is forbidden.
- Database access happens only in repositories, which return ORM-inferred row types; services
  map rows to public API types.
- Raw SQL is allowed only via Drizzle's `sql` template (parameterised), never string
  concatenation.

**Rationale**: schema-as-code with inferred types gives compile-time safety end-to-end, and
reviewable migrations make database change auditable.

### VI. Green Build Gate

- `npm test` MUST pass and `npm run build` (typecheck + Vite SSR build to `dist/`) MUST succeed
  on every commit merged to the main branch. `npm run typecheck`, `npm run lint` and `npm test`
  MUST also pass at every individual task commit (Principle VIII).
- The built artefact (`npm start`) MUST boot and serve `/health` without dev tooling.
- A failing test, type error, lint error or build error blocks the merge; it is never
  "fixed later".

**Rationale**: a permanently deployable main branch is the precondition for fast, safe delivery.

### VII. Simplicity & Explicit Dependencies

- Dependencies are passed explicitly via factory functions (`createApp({ db })`,
  `createLearnersService({ repository, now, generateId })`); no global singletons or
  service locators, no module-level mutable state.
- Prefer the platform and existing dependencies; each new runtime dependency needs a stated
  reason in the plan's Complexity Tracking.
- YAGNI: build only what the current spec requires.

**Rationale**: explicit wiring keeps every unit replaceable in tests and the dependency graph
visible.

### VIII. Atomic, Revertable Task Commits

- Each task in `specs/<feature>/tasks.md` is delivered as exactly one commit containing the
  task's code, its tests, and the `[X]` mark for that task in `tasks.md`. A commit MUST NOT
  contain work from more than one task, and a task MUST NOT be spread across several commits.
- Every task commit MUST stand on its own: `npm run typecheck`, `npm run lint` and `npm test`
  (including the coverage threshold) pass at that commit, and `git revert <sha>` undoes exactly
  that one task.
- Task commits MUST NOT be bundled, squashed, reordered or otherwise rewritten before review.
- Task commit messages follow Conventional Commits and cite the task:
  - subject: `<type>(<feature>): <TaskID> <imperative summary>`
    (e.g. `feat(engines): T012 add engine list endpoint`);
  - body includes the line `Spec: specs/<feature>/tasks.md#<TaskID>`.
- Spec artifacts (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`,
  `tasks.md`, checklists) are committed as `docs(<feature>): ...` before the first task commit.
- Tasks MUST be sized so that each one can satisfy the rules above; a task that cannot be green
  on its own is split or merged at `/speckit-tasks` time, not at commit time.

**Rationale**: one green commit per task makes the history a readable map of the spec, lets a
reviewer check work task by task, and lets any single task be rolled back without collateral.

## Technology Stack & Constraints

| Concern        | Choice                                                         |
| -------------- | -------------------------------------------------------------- |
| Runtime        | Node.js ≥ 22, ES modules                                       |
| Language       | TypeScript (strict, see Principle II)                          |
| HTTP framework | Express 5 (native async error propagation)                     |
| Validation     | Zod 4                                                          |
| ORM            | Drizzle ORM + drizzle-kit; SQLite (`better-sqlite3`) by default |
| Build          | Vite (SSR build, dependencies externalised) → `dist/server.js` |
| Tests          | Jest + ts-jest + jest-cucumber (Gherkin) + supertest           |
| Lint           | ESLint + typescript-eslint `strictTypeChecked`                 |

- Path aliases `@/*` → `src/*` and `@test/*` → `test/*` are used across the codebase and MUST
  be kept in sync in `tsconfig.json`, `vite.config.ts` and `jest.config.ts`.
- Secrets live only in environment variables; `.env` is never committed (`.env.example` is).
- JSON request bodies are limited (100 kB default); `x-powered-by` stays disabled.

## Development Workflow & Quality Gates

Agents run the Spec Kit steps straight through, with no human review or approval stop between
steps or before implementation:

1. `/speckit-specify` → spec with prioritised user stories and Given/When/Then acceptance
   scenarios.
2. `/speckit-clarify` → resolve underspecified areas and encode the answers in the spec.
3. `/speckit-plan` → plan whose Constitution Check confirms Principles I–VIII; the feature
   folder layout follows Principle I.
4. `/speckit-tasks` → tasks ordered by layer (schema/migration, repository, service, routes),
   each task carrying the Gherkin scenarios and step definitions that cover it, sized per
   Principle VIII.
5. `/speckit-analyze` → cross-artifact consistency check; CRITICAL findings are fixed in the
   artifacts before implementing.
6. Commit the spec artifacts as `docs(<feature>): ...`.
7. `/speckit-implement` → implement task by task, one revertable commit per task
   (Principle VIII), observing Red before Green inside each task (Principle III).

**The spec is the source of truth.** An agent MUST stop and ask when it finds a real gap, a
contradiction, or a product decision it cannot settle from the spec and its artifacts; it MUST
NOT guess or invent product behaviour. Anything the spec settles is not a reason to stop.

Reviewability comes from, in order:

- per-task commits (Principle VIII), reviewable and revertable one at a time;
- a QA verification pass after implementation: an independent QA agent checks every
  acceptance criterion in the spec and runs the gates below, and its findings are fixed
  (as new tasks, each its own commit) before the branch is offered for review;
- human review of the branch or pull request before it merges. This is the only mandatory
  human gate. Code review verifies constitution compliance; deviations are recorded in the
  plan's Complexity Tracking table with justification.

Before merge, all of the following MUST succeed locally and in CI:
`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Governance

- This constitution supersedes other practices and conventions in this repository.
- Amendments are made via `/speckit-constitution`, in a pull request that states the change,
  its rationale and any migration needed for existing code.
- Versioning follows semantic versioning: MAJOR for removing or redefining a principle, MINOR
  for adding a principle/section or materially expanding guidance, PATCH for clarifications.
- Every plan's Constitution Check and every code review MUST confirm compliance; unjustified
  violations block merge.
- Runtime development guidance for agents lives in `CLAUDE.md`.

**Version**: 1.1.0 | **Ratified**: 2026-09-30 | **Last Amended**: 2026-10-02
