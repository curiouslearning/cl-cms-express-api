<!--
Sync Impact Report
==================
Version change: 1.9.0 → 1.10.0 (MINOR, Git Issue #143, specs/143-ci-one-full-run T001)
Bump rationale: MINOR. Guidance is materially changed: fast mode is the default at every commit;
  CI on the pull request is a branch's one full test run; the full local run moves into the CMS
  release workflow's check step; machine load allows up to five agents. No principle is removed;
  Principle VIII keeps one green, revertable commit per task.
Modified principles:
  - VI. Green Build Gate: `npm test` and the build pass on the head of every pull request merged
    into `develop` or `main`, enforced by CI (was "every commit merged to the main branch"); the
    per-commit gates are Principle VIII's.
  - VIII. Atomic, Revertable Task Commits: a task commit passes typecheck, lint and the tests for
    the files it touches (fast mode, the default); the full gates run in CI on the pull request,
    and locally at every commit only in full local mode.
  - II and III (NON-NEGOTIABLE): unchanged. Typecheck and lint still run at every commit; the 80%
    coverage of `test:coverage` and `test:db` is enforced by CI on every pull request.
Added sections: none (Development Workflow: CI is the one full run, a red check is fixed one
  commit per failure, the migration exception; the release's step 2 names its three checks and
  step 1 gives them a place in the release pull request. Living Specs: fast mode the default,
  full local mode on request, heavy jobs)
Removed sections: none
Migration: none needed (process rules only; no code changes).
Other changes: the independent review starts once the branch's commits, living-document updates included, are in, and runs the
  fast-mode checks for what it reads, instead of waiting for a full local run.
Templates requiring updates:
  - .specify/templates/tasks-template.md ✅ updated (the gates line)
  - CLAUDE.md ✅ updated (Workflow, Commands, Adding a feature)
  - README.md ✅ updated (the gates sentences)
  - env.README.md ✅ updated (Local Postgres: when the full local run is used)
  - docs/specs/DEVSPEC.md ✅ updated (34.1, v0.37; a branch under the old rule, no fragments)
  - docs/specs/TESTSPEC.md ✅ updated (sections 40, 42 and 43, v0.40; the same)
Follow-up TODOs: the web repository's constitution and `CLAUDE.md`, the CL AI Workflow board
  (outside this repository).
Merged with 1.9.0 (Git Issue #137): "pushed once" is one push for the reviewed work; further
  pushes only fix CI, carry a person's review findings, or are the stamp push at merge time.
  The release's `gates` still runs `specs:check --require-stamped`.

Previous change: 1.9.0 (record kept as written)
Version change: 1.8.0 → 1.9.0 (MINOR, Git Issue #137, spec documents' numbers set at merge by
  script)
Bump rationale: MINOR. Guidance is materially expanded: change-log lines are fragments, the
  version, date, trace targets and TESTSPEC counts are written by `npm run specs:stamp` in the
  branch's last commit, and CI's `gates` job runs `npm run specs:check`. No principle is removed
  or redefined; Principle III (NON-NEGOTIABLE) is unchanged: its "the TESTSPEC counts are updated
  to match" now happens through the stamp.
Modified principles: none
Added sections: none (Living Specs gains the bullet Numbers at merge)
Removed sections: none
Migration: a branch in flight under the old rule finishes under it (Numbers at merge).
Other changes: Merging several branches stamps instead of resolving the documents by hand, and
  says what to do when `develop` moves after the stamp; Document updates are tasks names the
  fragment; CI on every pull request names the spec-documents check in `gates`.
Templates requiring updates:
  - .specify/templates/tasks-template.md ✅ updated (the documents' final phase: body and fragment)
  - CLAUDE.md ✅ updated (Workflow, Commands, Spec-driven workflow)
  - docs/specs/DEVSPEC.md, TESTSPEC.md ✅ updated by fragments (stamped at merge)
Follow-up TODOs: the same change in cl-cms-react-app (its own issue).
Review fixes (same version, after the independent review of the #137 branch):
  - Step 9 of the CMS flow names the stamp, for every branch; the release pull request's `gates`
    runs `specs:check --require-stamped`; a stamp refuses another issue's fragments unless `--all`.
    (Second review: step 9 stamps a branch that has fragments.)
  - Section 42 entries are fragments; the stamp writes the TESTSPEC's per-section scenario counts;
    prose and section-table rows keep the "keep both sides" rule.
  - The #136 rules: the stamp commit is the one commit allowed after the review, at merge time, with
    no TaskID (it is not a task commit, so Principle VIII's wording is unchanged), mechanical and
    not reviewed again; "pushed once" is one push for the reviewed work plus the stamp push.
  - The stamp changes only documents it stamps with a fragment (trace targets, counts); a branch
    under the old rule writes its counts by hand and does not stamp.
  - On a branch with any fragment, the check covers every document's Status line and change log.

Previous change: 1.8.0 (record kept as written)
Version change: 1.7.1 → 1.8.0 (MINOR, Git Issue #136, review before the pull request and a daily
  release workflow)
Bump rationale: MINOR. Guidance is materially expanded: the CMS flow is nine steps and ends at the
  merge into `develop`; the independent review happens before the pull request; a CMS release
  workflow, an exploration workflow and the "every part is releasable" rule are added; each issue
  names its workflow. No principle is removed or redefined.
Modified principles: none
Added sections: none (Development Workflow gains the paragraphs Each issue names its workflow, CMS
  release workflow, Every part is releasable and Exploration workflow; Order of work becomes CMS
  flow; the `main` paragraph is folded into the CMS release workflow)
Removed sections: none
Migration: none needed (process rules only; no code changes).
Other changes: the independent review reviews the branch locally once its full gates pass, before
  it is pushed; the pull request description lists the findings and the commits that fixed them;
  the branch is pushed once. The feature map card says merged, waiting for release, at the merge
  into `develop`. The pull request from `develop` into `main` is opened once each working day,
  carries several issues, and closes them at the merge.
Templates requiring updates:
  - .specify/templates/*.md ✅ no change needed (none states the order of work or the release)
  - CLAUDE.md ✅ updated (Workflow)
  - README.md ✅ no change needed (it says only that branches target `develop` and only `develop`
    is merged into `main`)
  - docs/specs/TESTSPEC.md ✅ updated (sections 40 and 43, v0.34)
Follow-up TODOs: none
Review fixes (same version, after the independent review of the #136 branch):
  - A merge into `main` does not deploy directly: it publishes the image and opens a pin pull
    request on cl-cms-infra-tofu, whose merge deploys the live (test) server (docs/deploy.md).
  - "Pushed once" means once rather than before and after the review, not a ban on later pushes:
    findings from the person's review become task commits, join the description's list and are
    pushed together.
  - Fast mode: the full gates run before the review and again after its last fix, before the
    push (one run when the review has no findings).
  - The release no longer waits for "`develop` is green", which cannot be checked (CI does not run
    on pushes to `develop`); its checks run in step 2.
  - At most one release pull request per repo is open at a time; on no, it is closed with the
    reason and the next working day starts again.
  - "The only mandatory human gate" is scoped to the CMS flow; the release and exploration
    workflows each have their own human decision.
  - Nits: the issue body names its workflow; small changes follow the CMS flow without the Spec
    Kit steps; the release pull request lists its issues as `Closes #n` lines, so they close on
    the merge into `main`, the default branch.
  - Who starts a release (decided by the user on 2026-12-17): only the person, when they ask; no
    agent opens a release pull request on its own. The session says, at most once a working day,
    when `develop` has merged work since the last release and no hold is recorded, and waits.
  - Two repos (decided by the user on 2026-12-17): each repo releases on its own; when a web change
    needs an unreleased API change, the API releases first, or the hold is written on the feature
    map.

Previous change: 1.7.1 (record kept as written)
Version change: 1.7.0 → 1.7.1 (PATCH, Git Issue #131, specs/131-shard-test-db T004)
Bump rationale: PATCH. A clarification: CI now runs the Postgres suite as four shards, so Principle V's
  sentence naming the `test-db` job is reworded to stay true. No rule is added, removed or redefined.
Modified principles:
  - V. Typed Persistence via ORM: CI runs `npm run test:db` on Postgres 16 as four shards
    (`test-db-shard`), and its `test-db` job merges their coverage and applies the threshold (was: CI's
    `test-db` job runs `npm run test:db` on Postgres 16).
Added sections: none
Removed sections: none
Migration: none needed (CI only; local `npm run test:db` is unchanged).
Other changes: none. Development Workflow's list of CI checks (`gates`, `test-db`, `ci-scripts`,
  `workflows`) stays true: `test-db` is still the job that decides the Postgres result.
Templates requiring updates:
  - .specify/templates/*.md ✅ no change needed
  - CLAUDE.md ✅ no change needed (it says CI runs `test:db` as the `test-db` job, which gates it)
  - docs/specs/DEVSPEC.md, docs/specs/TESTSPEC.md ✅ updated in the same branch (T005, T006)
Follow-up TODOs: none.

Previous change: 1.7.0 (record kept as written)
Version change: 1.6.0 → 1.7.0 (MINOR, Git Issue #38, the workflow rules the user approved)
Bump rationale: MINOR. Guidance is materially expanded: branches, CI and an independent review on
  every pull request into `develop`, the final review of `develop` into `main`, fast mode's full gate
  at the end of the branch, tests for removed code, merging several branches, machine load, issues
  and the feature map. No principle is removed or redefined.
Modified principles:
  - III. Behaviour-Driven, Test-First Development: tests are never optional (the Spec Kit tasks
    command says otherwise; this principle wins); removed code takes its tests with it,
    and the pull request counts tests added and removed.
  - VIII. Atomic, Revertable Task Commits: pull requests merge with a merge commit (no squash or
    rebase).
Added sections: none (Development Workflow gains the paragraphs Order of work, Branches, CI on
  every pull request, `main` and Merging several branches; Living Specs gains Machine load)
Removed sections: none
Migration: none needed (process rules only; no code changes).
Other changes: clarify and analyze questions are answered by the agent and recorded in `spec.md`;
  the agent stops for a person only on a real product decision; the QA pass becomes the independent
  review of every pull request into `develop`; fast mode runs the full gates once before the pull
  request is opened (was: in CI before merging) and defines the gate for a documents-only commit.
Templates requiring updates:
  - .specify/templates/tasks-template.md ✅ updated (its "Additional unit tests" line no longer says
    "(if requested)"; it already said tests are mandatory)
  - .specify/templates/spec-template.md ✅ no change needed
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/checklist-template.md ✅ no change needed
  - CLAUDE.md, README.md ✅ updated
  - docs/specs/TESTSPEC.md ✅ updated (sections 40 and 43)
Follow-up TODOs:
  - "Human review of the branch or pull request before it merges" is kept as written: the rules of
    Git Issue #38 add the independent review and a person's go-ahead for `main`, and do not say
    whether a person must still review each pull request into `develop`.
  - The Spec Kit skills in `.claude/skills/` (clarify and analyze ask the user; tasks calls tests
    optional) are not changed; this constitution prevails where they conflict.

Previous change: 1.6.0 (record kept as written)
Version change: 1.5.0 → 1.6.0 (MINOR, issue #38, on the user's instruction)
Bump rationale: MINOR. A section is added: how the four living documents in `docs/specs/` (SDAD) and the Spec Kit
  feature folders fit together. Principle VIII's gate list is brought in line with `CLAUDE.md`, and fast mode is
  written down as a named exception to it. No principle is removed or redefined.
Modified principles:
  - V. Typed Persistence via ORM: says that CI's `test-db` job runs the Postgres suite (it said CI needs no database).
  - VI. Green Build Gate: points to Principle VIII for the gates at each task commit, where it named its own list.
  - VIII. Atomic, Revertable Task Commits: the gates at each commit are typecheck, lint, `test:coverage` and
    `test:db` (was typecheck, lint, `npm test`); fast mode is the one exception.
Added sections: Living Specs (SDAD) and Spec Kit
Removed sections: none
Other changes: Development Workflow gains step 0 (read the living documents) and the document-update tasks; "the
  spec is the source of truth" is reworded (the feature's spec governs the change, the living documents govern the
  product); the before-merge gates name the CI jobs.
Templates requiring updates:
  - .specify/templates/tasks-template.md ✅ updated (living-document tasks in the final phase)
  - .specify/templates/spec-template.md ✅ updated (requirement ids)
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/checklist-template.md ✅ no change needed
  - CLAUDE.md, README.md ✅ updated
  - docs/specs/TESTSPEC.md ✅ updated (section 43)
Follow-up TODOs:
  - The 1.5.0 record below says CI needs no database and no Docker; it is kept as written. The body is corrected.

Previous change: 1.5.0 (record kept as written)
Version change: 1.4.0 → 1.5.0 (MINOR, spec 016 T012, on the user's instruction for this feature)
Bump rationale: MINOR. Guidance is materially changed: local development no longer runs Postgres natively without
  Docker; it runs in WSL, with Postgres 16 and the quality gates in Docker containers. No principle is removed or
  redefined; `npm test` and CI still need no database and no Docker.
Modified principles:
  - V. Typed Persistence via ORM: local development runs in WSL with Postgres and the gates in containers.
Added sections: none
Removed sections: none
Other changes: Technology Stack table, Data row.
Templates requiring updates:
  - .specify/templates/*.md ✅ no change needed
  - README.md, CLAUDE.md, env.README.md ✅ updated by spec 016 T012
Follow-up TODOs: none

Previous change: 1.4.0 (record kept as written)
Version change: 1.3.0 → 1.4.0 (MINOR, spec 016 T005: reversible migrations, on the user's instruction for this feature)
Bump rationale: MINOR. Principle V gains rules: every migration ships with a down (or an irreversible note with
  manual steps) and a Postgres round-trip test, and migrations follow expand/contract so the previous image runs on
  the new schema. No principle is removed or redefined; the existing migrations already comply (spec 016 T001).
Modified principles:
  - V. Typed Persistence via ORM: downs in `drizzle/down/<tag>.sql`, guarded drops, `db:rollback`; expand/contract.
Added sections: none
Removed sections: none
Templates requiring updates:
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/spec-template.md ✅ no change needed
  - .specify/templates/tasks-template.md ✅ no change needed
  - .specify/templates/checklist-template.md ✅ no change needed
  - README.md, CLAUDE.md, docs/migrations.md, docs/deploy.md ✅ updated by spec 016 T005
Follow-up TODOs: none

Previous change: 1.3.0 (record kept as written)
Version change: 1.2.1 → 1.3.0 (MINOR, spec 008 T016: Postgres is now a real data source; B-LATER-1, local part)
Bump rationale: MINOR. Guidance is materially expanded: Principle V now describes Drizzle on Postgres as in use
  (no longer "arrives with B-LATER-1"), and Principle III adds repository contract scenarios and the database test
  suite. No principle is removed or redefined; mock-backed development and CI keep working unchanged.
Modified principles:
  - I. Feature-Driven Architecture: shared infrastructure lists the database client and migrations (src/shared/db).
  - II. Strict Type Safety: record types are the table rows (`$inferSelect`), minus internal columns such as an
    insertion-order `seq`.
  - III. Behaviour-Driven, Test-First Development: every repository has contract scenarios that its mock and its
    Postgres implementation both pass; API scenarios run on mocks in `npm test` and on a fresh, migrated, seeded
    Postgres database in `npm run test:db`; coverage is gated by each suite for the code it can run.
  - V. Typed Persistence via ORM: present tense; `DATA_SOURCE` = `mock` | `postgres`; `db:generate`,
    `db:migrate`, `db:seed`, `db:reset`; no `drizzle-kit push`; local Postgres is native (no Docker).
Added sections: none
Removed sections: none
Other changes: Technology Stack table, Data row.
Templates requiring updates:
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/spec-template.md ✅ no change needed
  - .specify/templates/tasks-template.md ✅ no change needed
  - .specify/templates/checklist-template.md ✅ no change needed
  - README.md ✅ updated by spec 008 T016
  - CLAUDE.md ✅ updated by spec 008 T016 (on the orchestrator's instruction for this feature)
Follow-up TODOs:
  - CI runs `npm test` only; `npm run test:db` needs a Postgres service in CI (out of scope for spec 008:
    `.circleci/config.yml` is not changed).

Previous change: 1.2.1 (record kept as written)
Version change: 1.2.0 → 1.2.1 (PATCH, spec 005 T006; this entry also lists the T011 corrections of the 1.2.0
  record below, which is kept exactly as written at 1.2.0)
Changes in 1.2.1:
  - II. Strict Type Safety: mock-backed features declare their `<X>Record` types once, next to the repository
    interface in `<feature>.repository.ts`; public API types stay in `<feature>.types.ts`. (1.2.0 said
    `<feature>.types.ts` for both, which did not match the code.)
  - V. Typed Persistence via ORM: no longer cites `npm run db:generate`, removed in spec 005; the script returns
    with B-LATER-1.
Corrections to the 1.2.0 entry below:
  - Its bump rationale should also have named the new rule in Principle V: no dependency may need a native
    (C++) build at install time, so `npm ci` works without build tools. Still MINOR.
  - "README.md ✅ updated by spec 005 T003" was premature: at 1.2.0 (T002) README was pending; T003 updated it.

Previous change: 1.1.0 → 1.2.0
Bump rationale: MINOR. Guidance is materially changed for the persistence layer (spec 005 removed the
  scaffold sample feature, SQLite and Drizzle). No principle is removed; Principle V keeps its rules (Drizzle,
  committed migrations, repository-only access, parameterised SQL) and now states that they apply once a
  feature has real tables. Not MAJOR: nothing existing code relied on is redefined, because no feature has tables.
Modified principles:
  - I. Feature-Driven Architecture: example composition function is now `enginesModule(...)`; the ORM schema is
    owned "once the feature has tables"; shared infrastructure lists the data-source registry.
  - II. Strict Type Safety: ORM-inferred row types apply to features with tables; mock-backed features declare
    their record types once, in `<feature>.types.ts`.
  - III. Behaviour-Driven, Test-First Development: API scenarios run against fresh mock repositories (a fresh,
    migrated test database once a feature has tables).
  - V. Typed Persistence via ORM: applies once a feature has tables; Drizzle (Postgres via the pure-JavaScript
    `pg` driver) and drizzle-kit are added with the first one (B-LATER-1); until then features use repository
    interfaces backed by mocks, selected by `DATA_SOURCE`. No native-build dependency.
  - VII. Simplicity & Explicit Dependencies: examples use `createApp({ repositories, ... })` and
    `createEnginesService({ repository, onChange })`.
Added sections: none
Removed sections: none
Other changes: Technology Stack table, ORM row (Drizzle + Postgres arrive with B-LATER-1; no SQLite).
Templates requiring updates:
  - .specify/templates/plan-template.md ✅ no change needed (reads gates from this file at runtime)
  - .specify/templates/spec-template.md ✅ no change needed
  - .specify/templates/tasks-template.md ✅ no change needed (no sample-feature, SQLite or Drizzle references)
  - .specify/templates/checklist-template.md ✅ no change needed
  - README.md ✅ updated by spec 005 T003 ("Adding a feature" uses a fictional `widgets` example)
  - CLAUDE.md ⚠ pending: its "Adding a feature" section still describes the removed sample feature; the agent may
    change CLAUDE.md only on the user's own instruction (spec 005 T004)
Follow-up TODOs:
  - .claude/skills/speckit-implement/SKILL.md step 2 still asks the user before implementing when
    checklists have unchecked items, and does not describe per-task commits. Skills are not
    synced by /speckit-constitution; this constitution prevails where they conflict.
  - Principle VIII "revertable" holds only newest-first on interleaved stacks (decision M9, see
    specs/002-cms-api-contract/review-notes.md); not amended here.
-->

# cl-cms-api Constitution

## Core Principles

### I. Feature-Driven Architecture

Code is organised by business capability, not by technical layer.

- Every capability lives in `src/features/<feature>/` and owns its routes, validation,
  service (business rules), repository (data access), types and tests, plus its ORM schema once
  it has database tables.
- Each feature exposes a single composition function from its `index.ts`
  (e.g. `enginesModule({ repository, onChange })`); `src/app.ts` only mounts feature routers and shared
  middleware, and wires cross-feature needs as ports.
- Features MUST NOT import another feature's internals. Cross-feature use goes through the
  other feature's public `index.ts` export.
- Cross-cutting infrastructure (data-source registry, HTTP errors, auth, storage, config, the database
  client, schema aggregator and migrations in `src/shared/db/`) lives in `src/shared/` or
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
- Types for persisted data MUST be inferred from the ORM schema (`$inferSelect`/`$inferInsert`, minus
  internal columns such as an insertion-order `seq`): a feature declares its stored record types
  (`<X>Record`) once, next to its repository interface in `<feature>.repository.ts`, and both the mock and
  the Postgres repository use them; its public API types live in `<feature>.types.ts`;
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
    `supertest`: against fresh mock repositories in `npm test`, and against a fresh, migrated, seeded
    Postgres test database in `npm run test:db`;
  - repository contract scenarios (`<feature>.repository.feature`) that every implementation of the
    feature's repository (the mock and Postgres) passes unchanged;
  - service-level scenarios (`<feature>.service.feature`) for business rules, using
    injected fakes for repositories, clocks and ID generators.
- Tests are never optional. Spec Kit's tasks command (`/speckit-tasks`) calls some tests
  optional ("if requested"); this principle wins.
- A change that removes code removes that code's tests in the same commit. No test stays for code
  that no longer exists or can no longer be reached. The pull request says how many tests it added
  and removed, and the TESTSPEC counts are updated to match.
- Tests MUST be deterministic and isolated: no shared state between scenarios, no network,
  no real clock or randomness in assertions.
- Global coverage MUST stay at or above 80% (branches, functions, lines, statements): `npm run
  test:coverage` measures the code that runs without a database, `npm run test:db` the code that
  needs one (`*.repository.postgres.ts`, `src/shared/db/`).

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

- Every repository is an async interface with an in-memory mock (`<feature>.repository.mock.ts` +
  `<feature>.fixtures.ts`) and a Postgres implementation (`<feature>.repository.postgres.ts`),
  registered in `src/shared/data/repositories.ts` and selected for the whole app by `DATA_SOURCE`
  (`mock` | `postgres`). `mock` needs no database: `npm test` and CI's `gates` job run on it.
- Real persistence uses **Drizzle ORM** on Postgres through the pure-JavaScript `pg` driver. Each
  feature declares its tables in `<feature>.schema.ts`, exported from its `index.ts` and re-exported
  by one shared schema module (`src/shared/db/schema.ts`) for the client and `drizzle-kit`. Local
  development runs in WSL: Postgres 16 runs as a `postgres:16` container and the quality gates run in
  `node:22-bookworm-slim` containers (a throwaway `postgres:16` for `npm run test:db`); `npm test` runs on
  the mocks and needs neither a database nor Docker. CI runs `npm run test:db` on Postgres 16 as four shards
  (`test-db-shard`, each with its own database), and its `test-db` job merges their coverage and applies the
  threshold.
- Dependencies that need a native (C++) build at install time are not allowed: `npm ci` must
  succeed without build tools (enforced by `src/shared/runtime/__tests__/install.service.feature`).
- Schema changes MUST ship as generated, committed migrations (`npm run db:generate` runs
  `drizzle-kit generate` into `drizzle/`; `npm run db:migrate` applies them); editing an applied
  migration and pushing the schema without a migration (`drizzle-kit push`) are forbidden.
  `db:seed` loads the fixtures idempotently and `db:reset` rebuilds a local database; both refuse a
  non-local database.
- Every migration MUST ship, in the same commit, with its down `drizzle/down/<tag>.sql`: SQL that returns the
  schema to the previous migration's, with a `-- guard:` for every table or column it destroys, or an
  `-- irreversible:` note with manual steps when no automatic down exists. `npm test` fails when a down is missing
  or malformed, and `npm run test:db` proves up → down → up for every migration. `db:rollback` applies downs and
  never destroys guarded data without `--allow-data-loss` (docs/migrations.md).
- Migrations follow expand/contract: a release only adds what the previous image can ignore (tables, nullable or
  defaulted columns, indexes); removing or tightening happens in a later release, once no running image uses it.
  Renames are never done in one step.
- Database access happens only in repositories, which return ORM-inferred row types; services
  map rows to public API types.
- Raw SQL is allowed only via Drizzle's `sql` template (parameterised), never string
  concatenation.

**Rationale**: schema-as-code with inferred types gives compile-time safety end-to-end, and
reviewable migrations make database change auditable.

### VI. Green Build Gate

- `npm test` MUST pass and `npm run build` (typecheck + Vite SSR build to `dist/`) MUST succeed
  on the head of every pull request merged into `develop` or `main`, enforced by CI (`gates`).
  Every individual task commit passes the gates named in Principle VIII.
- The built artefact (`npm start`) MUST boot and serve `/health` without dev tooling.
- A failing test, type error, lint error or build error blocks the merge; it is never
  "fixed later".

**Rationale**: a permanently deployable main branch is the precondition for fast, safe delivery.

### VII. Simplicity & Explicit Dependencies

- Dependencies are passed explicitly via factory functions (`createApp({ repositories, ... })`,
  `createEnginesService({ repository, onChange })`); no global singletons or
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
- Every task commit MUST stand on its own: `npm run typecheck`, `npm run lint` and the tests for
  the files it touches pass at that commit (fast mode, the default; see "Living Specs (SDAD) and
  Spec Kit"), and `git revert <sha>` undoes exactly that one task. The full gates
  (`npm run test:coverage`, including the coverage threshold, `npm run build` and
  `npm run test:db`) run in CI
  on the branch's pull request, and locally at every commit only in full local mode.
- Task commits MUST NOT be bundled, squashed, reordered or otherwise rewritten before review.
  Pull requests merge with a merge commit; no squash, no rebase.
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
| Data           | PostgreSQL 16 via Drizzle ORM + drizzle-kit on `pg` (`DATA_SOURCE=postgres`; locally a `postgres:16` container in WSL); in-memory mocks (`DATA_SOURCE=mock`) for tests and CI |
| Build          | Vite (SSR build, dependencies externalised) → `dist/server.js` |
| Tests          | Jest + ts-jest + jest-cucumber (Gherkin) + supertest           |
| Lint           | ESLint + typescript-eslint `strictTypeChecked`                 |

- Path aliases `@/*` → `src/*` and `@test/*` → `test/*` are used across the codebase and MUST
  be kept in sync in `tsconfig.json`, `vite.config.ts` and `jest.config.ts`.
- Secrets live only in environment variables; `.env` is never committed (`.env.example` is).
- JSON request bodies are limited (100 kB default); `x-powered-by` stays disabled.

## Development Workflow & Quality Gates

**Each issue names its workflow** in the issue body before work starts: the CMS flow for code
that ships, the exploration workflow for a question.

**CMS flow (order of work).** Nine steps, ending at the merge into `develop`: roadmap feature →
GitHub issue → read the four living documents → Spec Kit plan → Spec Kit implement → update the
living documents → review and fix → pull request into `develop` → merge (bring the branch up to
date with `develop`, stamp with `npm run specs:stamp` when the branch has fragments, let CI run,
merge; this holds whether or not other branches are merging). The issue is assigned
when work starts. The feature map is updated at the merge: the card says merged, waiting for
release. The agent asks the user when it cannot reach the roadmap or the feature map. Small
changes follow the CMS flow without the Spec Kit steps.

**CMS release workflow.** Five steps, meant to run once each working day. A release starts only
when the person asks for it: no agent opens a release pull request on its own. When `develop` has
merged work since the last release and no hold is recorded, the session says so, at most once a
working day, and waits. Step 2 is where the release's checks run, in full, once for the whole
release:

1. Open a pull request from `develop` into `main` that lists the issues it carries as
   `Closes #n` lines and has a place for the three check results of step 2.
2. It gets a light final review, and its checks run: (a) CI on the release pull request, the
   Postgres tests (`test-db`) included, whose `gates` job runs
   `npm run specs:check -- --require-stamped`, so a fragment not stamped or a count that differs
   from the code cannot reach `main`; (b) one full local run of `develop` in Docker
   (`npm run test:coverage`, `npm run build`, then `npm run test:db`), started when the pull request opens;
   (c) when the release carries a migration, the up → down → up round trip (in that `test:db`
   run) and the previous image's tests on the new schema (the previous release's tree with
   `develop`'s `drizzle/` folder, `npm run test:db`). The session that opened the release pull
   request runs (b) and (c) and writes the three results in its description.
3. A person says yes or no, with the three results in front of them. No is a valid answer: on no, the pull request is closed with the
   reason, and the next working day starts again.
4. It merges into `main` with a merge commit. This publishes the image and opens a pin pull
   request on cl-cms-infra-tofu; when that pull request merges, the live (test) server is
   deployed. Then someone confirms the pin pull request merged and the server came up.
5. The carried issues close on the merge into `main`, through their `Closes #n` lines (`main` is
   the default branch), and the feature map is updated.

An issue closes only when its work is on `main`. At most one release pull request per repo is
open at a time. Each repo releases on its own. When a web change needs an unreleased API change,
the API releases first, or the hold is written on the feature map.

**Every part is releasable.** A multi-part issue is split only into parts that are each safe to
release alone. When that is not possible, the hold and its reason are written on the feature
map, and no release opens until it lifts.

**Exploration workflow.** Six steps, for an issue that asks a question and ships no code:
question → investigate (reads and measures only) → findings → check by a second agent → a person
decides (choosing nothing is valid) → record (the findings on the issue, one new issue per chosen
option, the feature map, then the issue is closed). No branch, no feature folder, no code change.

**Branches.** A work branch is cut from `develop`, in its own git worktree, and named
`<issue number>-<short-name>`. Spec Kit creates no branch and assumes the main checkout, so the
branch and its worktree are made first and Spec Kit runs inside the worktree. The branch's pull
request targets `develop`; only `develop` is merged into `main`. Merge commits only; no squash,
no rebase.

Agents run the Spec Kit steps straight through, with no human review or approval stop between
steps or before implementation:

0. Read the relevant sections of the four living documents in `docs/specs/` (see "Living Specs
   (SDAD) and Spec Kit"). A request that conflicts with them is raised before any code is written.
1. `/speckit-specify` → spec with prioritised user stories and Given/When/Then acceptance
   scenarios.
2. `/speckit-clarify` → the agent answers the questions itself and records the answers in
   `spec.md`.
3. `/speckit-plan` → plan whose Constitution Check confirms Principles I–VIII; the feature
   folder layout follows Principle I.
4. `/speckit-tasks` → tasks ordered by layer (schema/migration, repository, service, routes),
   each task carrying the Gherkin scenarios and step definitions that cover it, sized per
   Principle VIII. The final phase holds one task per living document the change affects.
5. `/speckit-analyze` → cross-artifact consistency check; the agent answers its questions
   itself and records the answers in `spec.md`, and CRITICAL findings are fixed in the
   artifacts before implementing.
6. Commit the spec artifacts as `docs(<feature>): ...`.
7. `/speckit-implement` → implement task by task, one revertable commit per task
   (Principle VIII), observing Red before Green inside each task (Principle III).

**The feature's spec governs the change; the living documents govern the product.** An agent
stops for a person only on a real product decision: a gap or contradiction it cannot settle
from the living documents, the spec and its artifacts. It MUST NOT guess or invent product
behaviour. Anything they settle is not a reason to stop.

Reviewability comes from, in order:

- per-task commits (Principle VIII), reviewable and revertable one at a time;
- an independent review of every branch before its pull request: once the branch's
  commits, living-document updates included, are in, a reviewer separate from the author, started by the session that started the
  work, reviews the branch locally, before it is pushed, checking every acceptance criterion in
  the spec and running the fast-mode checks for what it reads. Each finding becomes a task with its own commit on the same
  branch. The pull request description lists the findings and the commits that fixed them. Then
  the branch is pushed, and CI runs: one push for the reviewed work, rather than before and after
  the review; further pushes only fix CI, carry findings from the person's review, or are the
  stamp push at merge time (see "Merging several branches"). Findings from
  the person's review of the pull request also become tasks with their own commits on the same
  branch, are added to the description's list, and are pushed together;
- human review of the branch or pull request before it merges. This is the only mandatory
  human gate in the CMS flow; the release and exploration workflows each have their own human
  decision. Code review verifies constitution compliance; deviations are recorded in the
  plan's Complexity Tracking table with justification.

**CI on every pull request.** CI runs on pull requests into `develop` as well as into `main`. A
pull request merges only when the CI jobs `gates` (the spec-documents check, lint, typecheck,
`test:coverage`, build),
`test-db`, `ci-scripts` and `workflows` are green on its head. This is a rule people follow:
GitHub does not enforce it on either branch. Nothing is published or deployed from `develop`.
CI on the pull request is the branch's one full test run: no full local run comes before the
push. A red check is fixed on the branch, one commit per failure, and pushed again. When the
same check is still red after two fix pushes, or the failure is flaky or in the infrastructure,
the agent stops and tells the person. One
exception: a branch that adds or changes a migration (anything under `drizzle/`, or any
`*.schema.ts`) runs
`npm run test:db` locally once before its push. In full local mode the same gates have also
passed locally at every commit (Principle VIII).

**Merging several branches.** One at a time: merge `develop` into the branch, run
`npm run specs:stamp` and commit its result as the branch's last commit (see "Numbers at merge"),
push, let CI run again, then merge. The stamp commit is the one commit allowed after the review,
made when the branch is brought up to date for merging. It is not a task commit: its subject is
`docs(<feature>): stamp the spec documents`, with no TaskID; its diff is mechanical (only what the
stamp writes) and needs no second review; it runs the gates of a documents-only commit and
`npm run specs:check`. The stamp takes only the branch's own fragments (the issue its
name starts with) and refuses those of another issue unless `--all` is passed, so a fragment left
by another branch is never relabelled. If `develop` moves before the merge, revert the stamp commit
(`git revert`; no history is rewritten), merge `develop` and stamp again.

## Living Specs (SDAD) and Spec Kit

- **Two kinds of spec.** The four documents in `docs/specs/` (`PRD.md`, `DEVSPEC.md`,
  `UISPEC.md`, `TESTSPEC.md`) describe the whole product as built and are the source of truth
  for its behaviour. A `specs/<###-feature>/` folder is the working paper for one change. Its
  spec governs the work while the change is being built; once the change merges, the four
  documents are the record and the folder is history. A merged folder MUST NOT be edited to
  follow later changes.
- **Read first.** Before `/speckit-specify`, read the sections of the four documents the change
  touches, starting from the PRD's traceability table.
- **Requirement ids.** `spec.md` names the requirement ids (R-01…) it touches. New behaviour
  gets the next free id in `docs/specs/PRD.md`, which holds the requirements for the whole CMS.
  Ids and section numbers are never renumbered; a removed section keeps its heading with a
  one-line note.
- **Document updates are tasks.** The final phase of `tasks.md` has one task per living document
  the change affects, each its own commit: the body of the document and its change-log fragment
  `docs/specs/changes/<issue>-<document>.md` (lines `- <author> — <one sentence>`, no date); a
  TESTSPEC section 42 entry is the fragment `<issue>-testspec-42.md` (a paragraph
  `**<title>.** <text>`, no date). The branch does not edit the `**Status:**` version, the
  `**Last updated:**` date, the `**Trace targets:**`, the TESTSPEC's count rows, the scenario
  counts of its section tables and their headings, section 42 or the change log by hand; a new
  feature file's row in a section table is written by hand, its count left to the stamp. The
  documents are updated in the same pull request as the code, never in a follow-up.
- **Numbers at merge.** When a branch is brought up to date for merging, after `develop` is
  merged into it, the agent runs `npm run specs:stamp` (`-- --dry-run` shows the changes first)
  and commits the result as the branch's last commit: each document with fragments gets its next
  version, the date, and the fragments' lines in its change log
  (`- YYYY-MM-DD — <author> — <one sentence>`), and its section fragments at the top of their
  section, dated; its trace targets and, for the TESTSPEC, its counts (section 1's rows, each
  section table's counts and headings) are written from the documents and the code; the fragments
  are removed. A document without a fragment is not changed (every change to a living document
  carries its change-log line), so counts that would change with no TESTSPEC fragment are
  refused. What it does not write (prose, the section tables' rows) is still resolved by keeping
  both sides when merging `develop` conflicts there. CI does not write to
  branches; it runs `npm run specs:check` in `gates`, which fails on a malformed fragment, on
  counts that differ from the code (unless a TESTSPEC fragment is pending) and, on a branch
  with any fragment, on any document whose Status line or change log was edited by hand. A branch started before
  this rule that already edited a version or a change log by hand finishes under the old rule:
  it resolves the documents by hand when it merges `develop` (the higher version, every
  change-log line), adds no fragments and does not stamp: it writes the counts by hand, as
  `npm run specs:check` gives them. The script never renumbers sections or requirement ids.
- **Pull request description.** It lists the changes per document under **Added** and
  **Removed** (**Changed** only where a rewrite is not a clean add or remove), gives each
  change-log line, and names every untouched document as "unchanged".
- **Small changes.** Typo fixes, dependency bumps, configuration changes and documentation-only
  changes need no feature folder. They keep the commit rules that do not depend on `tasks.md`
  (one concern per commit, Conventional Commits, the issue number in the body) and they still
  update the living documents when they change what those documents say.
- **Folder numbers.** A feature folder takes the number of its GitHub issue, padded to three
  digits (`specs/044-…` for issue #44; pass `--number 44` to `/speckit-specify`). An issue whose
  number is already used in `specs/` (#38 to #42 here) takes the next free number instead, and
  its `spec.md` names the issue. Issues for
  the API and the web app are both kept in `curiouslearning/cl-cms-express-api`, so the two
  repositories use the same number for the same piece of work. One issue has one folder per
  repository. Folders up to `042` were numbered in sequence; six of them share a number (`033`,
  `036` and `037`, two each) and keep their names, because commits cite their paths.
- **Fast mode.** The default. Before each commit: typecheck, lint and the tests for the files
  the commit touches, with the line `Gates (fast mode): <what was run>` in the commit body.
  The tests for the files it touches are the tests of each touched file's own folder:
  `npx jest <folder>` for every `src/features/<name>` touched (its `__tests__`), and for a file
  under `src/shared/<area>`, `scripts/` or `test/`, that area's own tests. `--findRelatedTests`
  is not used: every API steps file imports the whole app, so it runs the full suite; effects
  across features are CI's to catch. A change to a
  `*.postgres.ts` file or under `src/shared/db/` also runs its `*.db.steps.ts` files with
  `npm run test:db -- <paths> --coverageThreshold='{}'` (a subset cannot meet the global threshold). A
  commit that changes only documents runs lint and the tests that read those documents
  (`env-docs`, `developer-spec.service`, `architecture`); one that changes `docs/openapi.yaml`
  also runs the contract test (`src/shared/http/__tests__/contract.steps.ts`). Every other commit
  rule holds. There
  is no full local run at the end of the branch: CI on the pull request is the full run, and
  the release's check step runs the full suite locally once (see "CMS release workflow").
  **Full local mode** stays available when a person asks for it (for example when CI is down):
  the full gates then run locally at every commit.
- **Agents.** Plans and task lists live in the feature folder only. Orchestration tools (for
  example oh-my-claudecode) supply the agents that write, review and verify; their own planning
  workflows and plan files are not used in this repository.
- **Machine load.** Up to five agents at once. Each runs one test, typecheck, lint or build
  process at a time, in the foreground, with Jest at two workers (`--maxWorkers=2`);
  `npm run test:db` already runs in band, so it takes no worker flag. A full
  local suite (a migration branch's `test:db`, the release check, full local mode) is a heavy
  job; at most two heavy jobs run at once. Heavy jobs are counted as the running
  `cl-cms-gates-pg-*` containers (each heavy job's throwaway Postgres, `cl-cms-gates-pg-<issue>`;
  `docker ps --format '{{.Names}}'`); a new one waits while two are up. Documents-only work never
  waits for a heavy-job slot.

## Governance

- This constitution supersedes other practices and conventions in this repository.
- Amendments are made via `/speckit-constitution`, in a pull request that states the change,
  its rationale and any migration needed for existing code.
- Versioning follows semantic versioning: MAJOR for removing or redefining a principle, MINOR
  for adding a principle/section or materially expanding guidance, PATCH for clarifications.
- Every plan's Constitution Check and every code review MUST confirm compliance; unjustified
  violations block merge.
- Runtime development guidance for agents lives in `CLAUDE.md`.

**Version**: 1.10.0 | **Ratified**: 2026-09-30 | **Last Amended**: 2026-12-18
