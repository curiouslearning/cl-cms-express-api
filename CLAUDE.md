# cl-cms-api — agent guide

Follow `.specify/memory/constitution.md`; it overrides anything here.

`docs/specs/` (`PRD.md`, `DEVSPEC.md`, `UISPEC.md`, `TESTSPEC.md`) is the source of truth for behaviour: read the
relevant sections before a task and update them in the same pull request (see "Spec-driven workflow (SDAD)" below).

## Workflow

- Each issue names its workflow in the issue body before work starts: the CMS flow for code that
  ships, the exploration workflow for a question.
- CMS flow, nine steps, ending at the merge into `develop`: roadmap feature → GitHub issue → read
  the four spec documents → Spec Kit plan → Spec Kit implement → update the spec documents →
  review and fix → pull request into `develop` → merge (bring the branch up to date with
  `develop`, stamp (`npm run specs:stamp`) when the branch has fragments, let CI run, merge;
  alone or not). A person approves each push and each merge into `develop`. Assign
  the issue when work starts. Update
  the feature map at the merge: the card says merged, waiting for release. Ask the user when you
  cannot reach the roadmap or the feature map. Small changes follow the CMS flow without the Spec
  Kit steps.
- CMS release workflow, five steps, meant to run once each working day. A release starts only when
  the person asks for it: no agent opens a release pull request on its own. When `develop` has
  merged work since the last release and no hold is recorded, the session says so, at most once a
  working day, and waits. Step 2 is where the release's checks run, in full, once for the release:
  (1) open a pull request from `develop` into `main` that lists the issues it carries as
  `Closes #n` lines and has a place for the three check results; (2) it gets a light final review,
  and its checks run: CI on the release pull request (the Postgres tests included; `gates` runs
  `npm run specs:check -- --require-stamped`, so an unstamped fragment or a wrong count cannot reach
  `main`); one full local
  run of `develop` in Docker (`test:coverage`, `build`, then `test:db`), started when the pull request
  opens; and, when the release carries a migration, the up → down → up round trip (in that
  `test:db` run) and the previous image's tests on the new schema (the previous release's tree
  with `develop`'s `drizzle/` folder, `npm run test:db`). The session that opened the release pull
  request runs the full local run and the migration checks and writes the three results in its
  description;
  (3) a person says yes or no with them in front of them, and no is a valid answer: on no, close the pull request with the reason; the next working day starts again;
  (4) merge it into `main` with a merge commit. This publishes the image and opens a pin pull
  request on cl-cms-infra-tofu; when that pull request merges, the live (test) server is deployed.
  Then confirm the pin pull request merged and the server came up; (5) the carried issues close on
  the merge into `main`, through their `Closes #n` lines; update the feature map. An issue closes
  only when its work is on `main`. At most one release pull request per repo is open at a time. Each
  repo releases on its own. When a web change needs an unreleased API change, the API releases
  first, or the hold is written on the feature map.
- Every part is releasable: split a multi-part issue only into parts that are each safe to release
  alone. When that is not possible, write the hold and its reason on the feature map; no release
  opens until it lifts.
- Exploration workflow, six steps, for an issue that asks a question and ships no code: question →
  investigate (reads and measures only) → findings → check by a second agent → a person decides
  (choosing nothing is valid) → record (the findings on the issue, one new issue per chosen option,
  the feature map, then close the issue). No branch, no feature folder, no code change.
- Branches: cut each work branch from `develop`, in its own git worktree, named
  `<issue number>-<short-name>`. Spec Kit creates no branch, so make the branch and worktree first
  and run Spec Kit inside the worktree. The pull request targets `develop`; only `develop` is
  merged into `main`. Merge commits only; no squash, no rebase.
- Read the relevant sections of `docs/specs/` first, then run specify → clarify → plan → tasks →
  analyze → implement straight through; no human review stop before implementing. Answer the
  clarify and analyze questions yourself and record the answers in `spec.md`. Stop and ask only
  on a real product decision: a gap or contradiction the specs don't settle. Tests are never optional, whatever the
  Spec Kit tasks command says.
- The feature folder takes its GitHub issue's number: `specs/044-…` for issue #44 (pass
  `--number 44` to `/speckit-specify`; an issue whose number is already used, #38 to #42, takes
  the next free one). `spec.md` names the issue and the requirement ids
  (R-01…) it touches. The last tasks in `tasks.md` update the `docs/specs/` documents the change
  affects, one commit each: the body and the document's fragment (see "Spec-driven workflow").
- Small changes (typos, dependency bumps, config, docs only) need no feature folder; they cite
  the issue in the commit body and still update `docs/specs/` when they change what it says.
- Commit spec artifacts as `docs(<feature>): ...`, then one commit per task: its code, its
  tests and its `[X]` in `tasks.md`. Write the scenarios first and see them fail (red) before
  implementing. Light mode (below) runs before every commit, as its own step. No squashing, rebasing or `--no-verify`.
  Subject `<type>(<feature>): <TaskID> <summary>`, body `Spec: specs/<feature>/tasks.md#<TaskID>`
  (the stamp commit, below, is not a task and has no TaskID).
- A change that removes code removes that code's tests in the same commit; no test stays for code
  that no longer exists or can no longer be reached. The pull request says how many tests it
  added and removed, and the TESTSPEC counts are updated to match.
- New tests test each rule once, at the lowest layer that can prove it (TESTSPEC section 2.1): a business rule in a
  service scenario with fakes, storage behaviour in the repository contract, and in the API scenarios only the wiring:
  one happy path per route, the access and role checks, the error format, one scenario per error type per route, and
  one scenario per connection between features. The wiring of an MCP tool is one scenario per tool showing it returns
  what the REST route returns (and its access check where the tool has one); business rules are not repeated there. Do not
  repeat a rule at every layer. This applies to new tests only; never remove the only test of a behaviour, and never cut by coverage figures.
- Light mode, the default: a branch runs the fast checks locally, before each commit: `npm run typecheck`,
  `npm run lint`, `npm run specs:check`, and the tests of the files the commit touches plus the contract
  (`src/shared/http/__tests__/contract.steps.ts`), architecture (`architecture`) and document (`env-docs`,
  `developer-spec.service`) tests; add `Gates (light mode): <what was run>` to the commit body. The touched files'
  tests are the tests of each touched file's own folder: `npx jest <folder>`
  for every `src/features/<name>` touched (its `__tests__`), and for a file under `src/shared/<area>`,
  `scripts/` or `test/`, that area's own tests. Never `--findRelatedTests`: every API steps file
  imports the whole app, so it runs the full suite; effects across features are CI's to catch. Postgres only for
  a feature whose repository or migration changed (a `*.postgres.ts` file, a `*.schema.ts`, anything under
  `drizzle/`, or under `src/shared/db/`): its `*.db.steps.ts` files, in a throwaway `postgres:16`, with
  `npm run test:db -- <paths> --coverageThreshold='{}'` (a subset cannot meet the global threshold). A commit
  that changes only documents runs lint, `specs:check` and the tests that read those documents
  (`env-docs`, `developer-spec.service`, `architecture`); one that changes `docs/openapi.yaml` also
  runs the contract test. CI on the pull request is the full run; the full local run (`test:coverage`, `test:db`,
  the migration round trip and the previous release on the new schema) happens once, at release (the release
  workflow's step 2). Full local mode, only when a person asks for
  it (for example when CI is down): the full gates (`npm run typecheck`, `npm run lint`,
  `npm run test:coverage` (≥ 80%), `npm run build`, `npm run test:db`) run locally at every commit.
- CI runs on pull requests into `develop` and into `main`, and is a branch's one full test run. A
  pull request merges only when its checks are green (a rule we follow; GitHub does not enforce it
  on either branch). A red check is fixed on the branch, one commit per failure, and pushed again.
  When the same check is still red after two fix pushes, or the failure is flaky or in the
  infrastructure, stop and tell the person.
  Nothing is published or deployed from `develop`.
- Review before the pull request: once the branch's commits, living-document updates included, are in, a reviewer separate from
  the author reviews the branch locally, before it is pushed; the session that started the work starts
  the review. Each finding becomes a task with its own commit on the same branch. The pull request
  description lists the findings and the commits that fixed them. Then, once a person approves the push,
  the branch is pushed, and CI runs: one push for the reviewed work, rather than before and after the review; further
  pushes only fix CI, carry a person's review findings, or are the stamp push at merge time
  (below). A person also reviews the pull request
  before it merges (constitution, "Development Workflow & Quality Gates"). Findings from the
  person's review of the pull request also become tasks with their own commits on the same branch,
  are added to the description's list, and are pushed together.
- Merging several branches: one at a time. Merge `develop` into the branch, run
  `npm run specs:stamp` (after `-- --dry-run` to see it) and commit the result as the branch's
  last commit, `docs(<feature>): stamp the spec documents`, run `npm run specs:check -- --base
  origin/develop`, push, let CI run again, then merge. The stamp commit is the one commit allowed
  after the review, made when the branch is brought up to date for merging: it has no TaskID, its
  diff is mechanical (only what the stamp writes) and needs no second review; it runs the gates of a
  documents-only commit and `npm run specs:check`. The stamp takes only the branch's own fragments
  (the issue its name starts with) and refuses any other, which another branch left; remove it,
  or pass `-- --all` when it is meant (a fragment that reached `develop` unstamped is stamped by a
  fix-up branch from `develop` with `-- --all`). What the stamp does not write stays by hand and can still
  conflict: the documents' prose and the TESTSPEC's section-table rows (two branches adding rows
  next to each other in one table); resolve those by keeping both sides. If `develop` moves before the merge,
  `git revert` the stamp commit, merge `develop` and stamp again. A branch started before this
  rule (#137) that already edited a version or change log by hand finishes under the old rule:
  resolve the documents by keeping both sides (higher version, every change-log line), add no
  fragments and do not stamp: write the counts by hand as `npm run specs:check` gives them (the
  stamp changes only documents that have a fragment, and refuses counts it would change in a
  document without one).
- Machine load: up to five agents at once. Each runs one test, typecheck, lint or build process at
  a time, in the foreground, with Jest at two workers (for example
  `npm run test:coverage -- --maxWorkers=2`; `npm run test:db` runs in band, so pass it no worker
  flag). A full local suite (the release check,
  full local mode) is a heavy job: at most two run at once. Count them as the
  running `cl-cms-gates-pg-*` containers (name each heavy job's throwaway Postgres
  `cl-cms-gates-pg-<issue>`; `docker ps --format '{{.Names}}'`) and wait while two are up. Documents-only work
  never waits for a heavy-job slot.
- Plans and task lists live in the feature folder only, not in an orchestration tool's own plan
  files (for example `.omc/plans`).

## Commands

- `npm ci` — install (no C++ build tools needed; a test rejects packages that need node-gyp)
- `npm run dev` — watch mode (tsx); `npm run build` → `dist/server.js`; `npm start` runs it
- `npm test` — Gherkin scenarios via Jest + jest-cucumber
- `npm run test:coverage` — the gate: tests plus the 80% coverage threshold
- `npm run typecheck` / `npm run lint`
- `npm run specs:stamp [-- --dry-run] [-- --all] [-- --date YYYY-MM-DD]` — at merge time only: next version for each
  spec document with fragments, their change-log lines, their trace targets, the TESTSPEC's counts (it needs a
  TESTSPEC fragment to change them); no other document changes; removes the fragments. The date is today in UTC
  unless `--date`. Only
  the branch's own issue's fragments unless `--all`
- `npm run specs:check [-- --base <git ref>] [-- --require-stamped]` — fragments well formed, TESTSPEC counts match
  the code (unless a TESTSPEC fragment is pending), on a branch with any fragment no document's Status line or change log edited by hand; CI runs
  it in `gates`, with `--require-stamped` (no fragment left, counts always checked) when the base is `main`. Both
  count only the files git tracks (`git ls-files`), so a new feature file counts once it is added (`git add`)
- `npm run test:db` — repository contracts and every API scenario on Postgres, in a throwaway database it creates
  and drops (needs the local Postgres; not part of `npm test`; CI runs it as the `test-db` job). Locally, run only the scenarios of a feature whose repository or migration changed (light mode, "Workflow"); the whole suite runs at release.
- `npm run db:migrate` / `db:seed` / `db:reset` — apply migrations, load the fixtures (idempotent), or return the
  local database to the seeded state (seed and reset refuse a non-local `DATABASE_URL`)
- `npm run db:generate -- --name <change>` — generate a migration from the schema code; commit it under `drizzle/`.
  Never edit an applied migration; never `drizzle-kit push`.
- Every migration ships, in the same task commit, with its down `drizzle/down/<tag>.sql` (guards for what it drops, or
  an `-- irreversible:` note with manual steps); `npm test` fails without it, and `npm run test:db` round-trips it
  (up → down → up). Migrations are expand/contract: the previous image must keep working on the new schema. See
  `docs/migrations.md`.
- `npm run db:status` / `npm run db:rollback -- --to <tag>` — the schema's head; roll back with the downs (refuses to
  destroy data without `--allow-data-loss`, and a marked database without `--deployment <name>`).

Data: `DATA_SOURCE=postgres` (local `.env`) runs every repository on PostgreSQL 16. Development runs in WSL with
Docker: Postgres is a `postgres:16` container and the gates run in `node:22-bookworm-slim` with the repository mounted
(no host Node or Postgres); `test:db` uses a throwaway `postgres:16` reached over its container network, removed
afterwards. The local CMS stack is at `localhost:5710` (its Postgres `127.0.0.1:5711`; never seed, reset or roll it
back from here); the standalone API uses host port 5713. Setup and the gate commands: `env.README.md` ("Local
Postgres"). `DATA_SOURCE=mock` (the code default, `npm test` and CI) uses in-memory mocks and needs no database.

## Adding a feature

The layout is explained with a **made-up feature, `widgets`**. It does not exist in `src/`; copy the shape, not the
names. Real features to read alongside it: `engines`, `languages` and `mcp-tokens`.

```
src/features/widgets/
  index.ts                     # widgetsModule(deps): Router, the composition root; re-exports the public API
  widgets.routes.ts            # HTTP only: parse params/body/query with Zod, guard roles, call the service
  widgets.service.ts           # business rules; deps injected (repository, ports, clock, id generator)
  widgets.repository.ts        # async interface: WidgetsRepository and its WidgetRecord
  widgets.repository.mock.ts   # createMockWidgetsRepository(): in-memory implementation
  widgets.fixtures.ts          # seed records for the mock (fresh copy per repository) and for db:seed
  widgets.schema.ts            # Drizzle table(s): widgetsTable
  widgets.repository.postgres.ts # createPostgresWidgetsRepository(db) + seedWidgets(db)
  widgets.validation.ts        # Zod schemas + z.infer input types
  widgets.types.ts             # public API types (what the routes send back)
  __tests__/
    widgets.api.feature        # Gherkin through HTTP (supertest against the whole app)
    widgets.api.steps.ts       # just: bindApiFeature(__dirname, 'widgets.api.feature')
    widgets.service.feature    # business rules with fakes
    widgets.service.steps.ts   # loadFeature(featurePath(__dirname, 'widgets.service.feature'))
    widgets.repository.feature # repository contract: the mock and Postgres must both pass it
    widgets.repository.contract.ts # its step definitions, taking a repository factory
    widgets.repository.steps.ts # bound to the mock (npm test)
    widgets.repository.db.steps.ts # bound to Postgres (npm run test:db)
```

What goes where:

- **`index.ts`** exports `widgetsModule({ repository, onChange })`, which builds the service and returns its
  router. It also exports `createMockWidgetsRepository` and the `WidgetsRepository` and `Widget` types.
  Nothing outside the feature imports any other file of it; the architecture test enforces this.
- **`widgets.routes.ts`**: `router.get('/:id', …)` parses `req.params` with a schema from `widgets.validation.ts`,
  calls `service.get(id)` and sends JSON. Writes add `requireRole(EDITOR_ROLES)` from `@/shared/auth/auth`. Creates
  answer `201` with `Location`, deletes `204`. Errors are thrown as `AppError` subclasses, never sent by hand.
- **`widgets.service.ts`**: `createWidgetsService({ repository, onChange })` holds the rules ("a widget name is
  unique", "deleting a published widget is a conflict") and never sees `req` or `res`.
- **`widgets.repository.ts` / `.mock.ts` / `.fixtures.ts`**: the interface, its `WidgetRecord` (the row type,
  `typeof widgetsTable.$inferSelect`) and the list comparators both implementations use. The mock keeps records in a
  `Map`, seeded from the fixtures.
- **`widgets.schema.ts` / `.repository.postgres.ts`**: the Drizzle tables (`instant()` from `@/shared/db/columns`
  for dates, `text` ids generated by the app, `json` for nested values, no foreign keys) and the Postgres repository,
  which must behave exactly like the mock: same results, order (sort in JS with the shared comparator; a `seq`
  column where ties keep insertion order), "not found"/"already taken" outcomes, and atomic writes.
- **Cross-feature needs** (for example "does this engine exist?") are ports in the service deps, such as
  `engineExists: (slug) => Promise<boolean>`. `src/app.ts` wires them; `widgets` never imports `@/features/engines`
  internals.

Wiring it in:

1. **Register the repository** in `src/shared/data/repositories.ts`: add `widgets: WidgetsRepository` to
   `Repositories`, `createMockWidgetsRepository()` to `createMockRepositories()` and
   `createPostgresWidgetsRepository(db)` to `createPostgresRepositories()`. Export the table from the feature's
   `index.ts` and add it to `src/shared/db/schema.ts`; add `seedWidgets` to `src/shared/db/seed.ts`; run
   `npm run db:generate -- --name widgets`.
2. **Mount it** in `buildCms` (`src/app.ts`) by adding a row to the mount table, with an access level:
   `{ path: '/api/widgets', access: 'signed-in', router: widgetsModule({ repository: repos.widgets, onChange }) }`.
   The levels are `public` (no credential), `signed-in` (session or bearer token) and `session` (session only).
   Role checks stay on the routes (`requireRole`).
3. **Document it** in `docs/openapi.yaml`. Add each operation with its `operationId`, `security` matching the
   access level (`[]` for public; `cookieAuth` only for session-only) and `x-roles` matching the route's
   `requireRole`. Add a `400` response on every operation with a path parameter, and its schemas. The contract test
   (`src/shared/http/__tests__/contract.feature`) fails until the mounted routes, their security and their roles
   all match the document.
4. **Test it**: write the scenarios first, run them and see them fail (red), then implement. Run
   `npm run typecheck`, `npm run lint`, `npm run specs:check` and the tests for the files you touched plus the
   contract, architecture and document tests before committing (light mode), with `test:db` for this feature's
   `*.db.steps.ts` when its repository or migration changed; CI on
   the pull request runs `npm run test:coverage` (≥ 80%), `npm run build` and `npm run test:db`.

Jest only picks up `*.steps.ts`; load the sibling `.feature` with
`loadFeature(featurePath(__dirname, '<name>.feature'))`. API steps live in `test/support/api-steps.ts`.

## Spec-driven workflow (SDAD)

The four spec documents under `docs/specs/` (`PRD.md`, `DEVSPEC.md`,
`UISPEC.md`, `TESTSPEC.md`) are the source of truth for product behavior.
The product requirements (`PRD.md`, ids R-01…) are written here for the whole
CMS; the web repo's PRD points to them. Screens are in the web repo's UISPEC.

- **Before any new task:** Read the relevant sections of the four specs
  first. Treat them as authoritative. If a request conflicts with the
  specs, surface the conflict before coding.
- **Before opening any pull request:** bring the specs up to date as part
  of the same branch. Never leave spec updates for a follow-up task. For
  every spec the change affects:
  1. Edit the body of the spec to reflect the new behavior (add, remove
     or rewrite sections as needed, leaving no drift behind).
  2. Write its change-log line(s) in a fragment,
     `docs/specs/changes/<issue>-<prd|devspec|uispec|testspec>.md`, one
     file per document per branch, each line
     `- <author> — <one-sentence description of change>` (no date; a
     review fix adds a line to the same file). A TESTSPEC section 42
     entry is a fragment too, `docs/specs/changes/<issue>-testspec-42.md`,
     one paragraph `**<title>.** <text>` (no date), next to a line in the
     branch's `testspec` fragment.
  3. Never edit the `**Status:**` version, the `**Last updated:**` date,
     the `**Trace targets:**`, the TESTSPEC's count rows, the scenario
     counts of its section tables and their `· N scenarios` headings,
     section 42 or the change log by hand: `npm run specs:stamp` writes
     them (the change log in the exact format
     `- YYYY-MM-DD — <author> — <sentence>`, section 42's entries at its
     top, dated), when the branch is brought up to date for merging (see
     "Merging several branches"). A new feature file still gets its row
     in a TESTSPEC section table by hand (any count; the stamp writes it).
- **In the pull request description (and the final message):** give a
  summary listing every change made, grouped by spec, with two sub-lists
  per spec: **Added** and **Removed** (use "Changed" only if a rewrite
  isn't a clean add/remove). Include the change-log line written to each
  spec (the fragment's lines, or the stamped lines once stamped).
- Specs that were not touched by the task must be called out as
  "unchanged" in the summary so the user can confirm nothing was missed.
- The `**Status:**` line holds the version number and one short note (the
  stamp writes the issues, `Git Issue #n`). History belongs in the change log.
- Section numbers and requirement ids (R-01…) are never renumbered. When a
  section is removed, keep its heading with a one-line note.
- A `specs/<###-feature>/` folder is the working paper for one change, and
  the four documents are the lasting description of the whole product. Once
  a change merges, the four documents are the record; a merged folder is
  not edited to follow later changes. The full rules are in the
  constitution, "Living Specs (SDAD) and Spec Kit".
- Background: Spec-Driven AI Development (SDAD),
  https://medium.com/@guruduth.banavar/spec-driven-ai-development-engineering-discipline-for-the-ai-coding-era-22a678067b1c
