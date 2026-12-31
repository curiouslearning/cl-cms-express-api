# TESTSPEC — Curious Learning CMS (API)

**Status:** v0.74 (Git Issue #45) · **Last updated:** 2026-12-31
**Trace targets:** PRD v0.51 · DEVSPEC v0.70 · UISPEC v0.2

This document is the source of truth for how the API's requirements are checked: which tests exist, where they live,
how to run them, which requirement (R-01 to R-66, defined in the PRD) each test group checks, which checks are done by
hand, and what counts as passing. It introduces no behaviour: behaviour is in the DEVSPEC, requirements in the PRD.

Written from reading the code at `934e6fe` (`main`); not checked by running the tests or the app, except where a
section says so. Scenario counts below were taken with `grep -cE '^\s*(Scenario|Scenario Outline):'` on each
`.feature` file at that commit. UI text (Git Issue #43, R-47 to R-49) was added on 2026-12-10 from the code at
`5242b53`: sections 1, 13, 27, 34, 39 and 42 give the counts there, taken the same way. Requirements rules (Git
Issue #72) were added on 2026-12-11 from the code at `5f73f9e` and merged with `develop` (`6af7a60`) on 2026-12-14;
sections 1, 19, 42 and 43 now give the counts on that merged tree, taken the same way. The review fixes for the work
merged on 11 December (2026-12-14) recounted, the same way, every feature file they changed and its section. The
Home page summary (Git Issue #111, 2026-12-16) added two feature files, counted the same way (sections 1, 2, 39, 42
and 45). The users list with deactivated users (Git Issue #117, 2026-12-16) added scenarios to two feature files,
counted the same way (sections 1, 8 and 42). The MCP admin tools (Git Issue #113, 2026-12-16) added two feature files
and scenarios to two more, counted the same way on `113-mcp-admin-tools` (sections 1, 18, 19, 27 and 42); the review
of its pull request #129 (2026-12-17) added scenarios to three of them, counted the same way. The Postgres tests in
four shards (Git Issue #131, 2026-12-17) added one feature file and scenarios to another, counted the same way on
`131-shard-test-db` (sections 1, 4, 5, 6, 35, 42 and 43); the review of its pull request #135 added scenarios to the
first, counted the same way. Syllable and sentence
references (Git Issue #114, 2026-12-17) added three feature files and scenarios to four more, counted the same way on
`114-reference-kinds` (sections 1, 13, 18, 20, 39 and 42); the review of its pull request #134 (2026-12-17) added one
feature file and rewrote one, counted the same way (sections 1, 18, 33, 39 and 42). The merges of `develop` into `114-reference-kinds` (2026-12-17), with Manifests in the API (Git Issue #121) and then the
Postgres tests in four shards (Git Issue #131), were recounted the same way on the merged tree (sections 1, 20 and 42).
The review of Manifests in the API pull request 2 (Git Issue #121, 2026-12-17) added one feature file and scenarios
to three more, counted the same way on `121-manifests-publish` (sections 1, 15, 39, 42 and 46).
Manifests in the API pull request 3 (Git Issue #121, 2026-12-18) changed the expected document versions in three
feature files and added or removed no scenario; recounted the same way on `121-manifests-docs`, every count stands
(sections 29 and 42).
One clock read per MCP token (Git Issue #142, 2026-12-18) added one scenario to `mcp-tokens.service.feature`,
counted the same way on `142-token-clock-once` (sections 1, 9 and 42).

---

## 1. Summary [auto]

| Item | Value |
|---|---|
| Test runner | Jest 30 with `ts-jest`, scenarios written in Gherkin and bound with `jest-cucumber` 4 |
| HTTP driver | `supertest` against the whole Express app (`createAppWithCms` in `src/app.ts`), served on 127.0.0.1 only (section 3) |
| Feature files | 339 (`*.feature` under `src/` and `test/`) |
| Scenario lines | 3969, of which 544 are `Scenario Outline` (each outline runs once per `Examples` row, so Jest reports more tests) |
| Step files | 371 `*.steps.ts`: 318 run in `npm test`, 182 run in `npm run test:db` (some run in both) |
| MCP tools | 76 (entries in `docs/mcp-tools.md`, which `mcp.contract.feature` keeps equal to the registered tools) |
| Coverage gate | 80% global branches, functions, lines and statements, in both `jest.config.ts` and `jest.db.config.ts` |
| CI | `.github/workflows/ci.yml`: four checks `gates`, `test-db`, `ci-scripts`, `workflows`; `test-db` merges the four `test-db-shard` jobs (Git Issue #131) |

Every test is a Gherkin scenario: Jest only picks up `*.steps.ts`, each loading its sibling `.feature`.

The rows `Feature files`, `Scenario lines`, `Step files` and `MCP tools`, the scenario count in each row of the
section tables below, each heading's `· N scenarios` (the sum of its rows) and section 42's entries (fragments
`<issue>-testspec-42.md`, dated when stamped) are written by `npm run specs:stamp` when a branch is brought up to date
for merging (Git Issue #137; DEVSPEC 34.5), never by hand, so two branches do not conflict on them.
`npm run specs:check` in the `gates` job fails when one of those counts differs from the code (unless a TESTSPEC
fragment is pending; always on a pull request into `main`), when a feature file has no row, or when a row names no
file. How they grew is in the change log. Still written by hand, and so still able to conflict: the prose and the
table rows themselves (a new feature file's row is added by hand, its count left to the stamp; two branches adding
rows next to each other in one table both keep theirs when the merge is resolved).

## 2. Test layers [auto]

| Layer | File pattern | Drives | Data | Runs in |
|---|---|---|---|---|
| API scenarios | `<feature>[.<topic>].api.feature` + `.api.steps.ts` (`bindApiFeature`) | HTTP through `supertest`, the whole app with every feature mounted | fresh mock repositories per scenario (`npm test`); a migrated, reset Postgres database (`test:db`) | both |
| MCP scenarios | `<feature>[.<topic>].mcp.feature` + `.mcp.api.steps.ts` (`bindMcpFeature`, `bindMcpHttpFeature`) | MCP tools through `POST /api/mcp` or the app's tool registry | as API scenarios | both |
| Service scenarios | `<feature>[.<topic>].service.feature` + `.service.steps.ts` (every service-level file since Git Issue #73; only the guards below keep their own names) | one service or pure module, with injected fakes (repositories, clocks, id generators, ports) | in-memory | `npm test` |
| Repository contracts | `<feature>[.<topic>].repository.feature` + `.contract.ts` | the repository interface | mock (`.repository.steps.ts`) and Postgres (`.repository.db.steps.ts`) bind the same scenarios | both, one binding each |
| Postgres-only scenarios | `*.db.feature` + `*.db.steps.ts` | database constraints, triggers, migrations, CLI | throwaway Postgres database | `test:db` |
| Database tools | `src/shared/db/__tests__/*` | `scripts/db.ts` commands, migrations, rollback, backfills | service files in both suites; `.db.` files on Postgres only | both |
| Architecture and contract guards | `architecture.feature`, `contract.feature`, `mcp.contract.feature`, `env-docs.feature`, `install.service.feature`, `mcp.dependencies.feature`, `v2-format.drift.feature` | source files, `docs/openapi.yaml`, `docs/mcp-tools.md`, `.env.example`, `package-lock.json` | none | `npm test` |
| Migration round-trip | `rollback.db.feature`, `scripts.db.feature`, `migrations.service.feature` | every `drizzle/` migration and its `drizzle/down/<tag>.sql` | throwaway and scratch Postgres databases | `test:db` (the down-file checks also in `npm test`) |
| CI and runtime | `src/shared/runtime/__tests__/*` | `Dockerfile`, `.github/workflows/*.yml`, `scripts/ci/*.sh`, `deploy/test-vm.env.example` | files; CI scripts run under bash with stub commands (`test/support/bash.ts`) | `npm test` |

The constitution (`.specify/memory/constitution.md`, Principle III) asks every feature for API, repository-contract and
service scenarios. Features without a repository of their own (`activity-library`, `home`, `language-assets`, `recording-worklist`, `developer-spec`,
`mcp`, `v2-format`, `v2-publish`) have none.

### 2.1 Where a new test belongs

Each rule is tested once, at the lowest layer that can prove it (Git Issue #133, decided in #80). This is about
new tests; existing ones are not removed for it, and the only test of a behaviour is never removed. Coverage figures are
not used to choose what to cut.

| The rule is about | It is proved in | Not repeated in |
|---|---|---|
| A business rule (what is allowed, refused, defaulted, ordered, filtered) | a service scenario, with fakes | the API scenarios, the MCP scenarios |
| Storage behaviour (what is kept, found, refused as taken, written atomically) | the repository contract, on the mock and on Postgres | the service scenarios |
| The wiring of a route | the API scenarios: one happy path per route, the access and role checks, the error format, one scenario per error type per route | a second happy path, or the rule's every branch |
| The wiring of an MCP tool | the MCP scenarios: one per tool showing it returns what the REST route returns, and its access check where the tool has one | the rule's branches |
| A check one feature makes of another (a port wired in `src/app.ts`) | one API scenario per connection | the service scenarios of either feature |

An API scenario that is the only test that two features are connected stays, even when it looks like a repeat.

Example, `languages`: "the list can be limited to some statuses" is a scenario in `languages.service.feature`. A new
rule of that kind (say, a second filter) gets one service scenario. The existing API file has several filter cases and
they stay; new API scenarios keep one filter case, the one that proves the query parameter reaches the service, and the
`400` for a bad value, and do not repeat each filter combination.
Three scenarios for one rule (service, API, MCP) is what this section stops.

## 3. Shared test support (`test/support/`) [auto]

| File | What it gives the scenarios |
|---|---|
| `test-app.ts` | `createTestContext`: a fully wired app on mock repositories, or on Postgres when `test:db` set up a database; a stub schema server for app schema URLs, a fake Firebase key server, a recording CDN purger, captured JSON logs, `restart()` and `drain()`; the app's own HTTP server (`server`), which listens once `ready` has resolved and is closed by `dispose()`, which every scenario awaits (it then closes the context's own pool and removes the local store directory, the latter also when the close fails: `releaseStores`); object store `memory` (default), `local` (temp directory) or `gcs` (the GCS driver on a fake bucket); fixed clocks such as `REVISIONS_TEST_NOW` |
| `test-server.ts` | The tests' only HTTP servers for an app, and the only import of `supertest`: `request(server)`, and `withTestServer(app, use)` for a small app without a context |
| `api-steps.ts` | The shared HTTP step library (`apiSteps`, `bindApiFeature`): sign in as a mock user (`x-mock-user` header), send requests, check status, body, headers, JSON Schema validity |
| `mcp-steps.ts`, `mcp-http-steps.ts` | Step libraries for MCP tool calls, through the registry and through `POST /api/mcp`; `probeRouter` for probe tools |
| `mcp-token-fixture.ts`, `mcp-write-samples.ts` | Tokens per role and permission; sample inputs for every write tool |
| `service-steps.ts` | `captureError`, `expectErrorNamed` for service scenarios |
| `database.ts`, `database-env.ts` | Pool on the throwaway database, `resetTestDatabase()` between scenarios, scratch database names `<run database>_<hex>_scratch` |
| `db-global-setup.ts`, `db-global-teardown.ts`, `db-setup.ts` | `test:db` only: create and migrate `cms_test_<hex>` next to `DATABASE_URL` (refused unless local), drop it and every scratch database afterwards, close the pool after each file |
| `firebase-tokens.ts`, `fixtures/securetoken-test-cert.pem` | Test-only signing key and key server for Firebase ID tokens |
| `fake-gcs-bucket.ts`, `fake-gcs-transport.ts` | In-memory GCS bucket and an HTTP transport for the real `@google-cloud/storage` client |
| `fake-cloud-sql-connector.ts` | Stand-in for the Cloud SQL connector |
| `zip-fixtures.ts`, `encoding.ts` | ZIP builders for uploads and packs; byte and encoding helpers |
| `bash.ts` | `runBash` for the CI script scenarios |

**Test servers listen on 127.0.0.1 only** (Git Issue #192). Given a bare app, `supertest` starts it on every address
and then connects to 127.0.0.1; macOS can hand out a port another program already holds there, and that program
answers instead of the app (`socket hang up`, or a wrong status). Linux refuses such a port. `request` refuses a server
that is not listening on 127.0.0.1, and `test-server.service.feature` (section 38) fails when a test file loads
`supertest` or `superagent` (an import, re-export, `require` or `jest.requireActual`, also with a type argument, a file
inside them too) other
than for their types, or calls `listen` without naming 127.0.0.1; the failure says what to use. `request` also asks to keep the
connection, as browsers do: without it, on macOS, an answer sent before a large body was read (a 401) could be lost to
`ECONNRESET`.

Feature-local fixtures live in `__tests__/fixtures/`. No scenario reaches the network, a real Google service, a real
bucket or a real CDN; the isolation rules are in the constitution, Principle III.

## 4. How to run the tests [auto]

| Command | What it runs | Needs |
|---|---|---|
| `npm ci` | Install | Node 22 (`engines: >=22`; CI pins 22.23.3). No C++ build tools |
| `npm test` | `jest` with `jest.config.ts`: every `*.steps.ts` except `*.db.steps.ts`, on mock repositories | nothing else: no database, no Docker, no network |
| `npm run test:coverage` | the same, with coverage and the 80% threshold | as `npm test` |
| `npm run test:db` | `jest --config jest.db.config.ts --runInBand --coverage`: every `*.db.steps.ts`, every step file under `src/shared/db/`, every `*.api.steps.ts` (API and MCP scenarios, `health.api.steps.ts` among them), on Postgres | `DATABASE_URL` (environment or `.env`, or the file named by `ENV_FILE`) pointing at a **local** Postgres 16 whose user may create and drop databases |
| `npm run test:db:merge-coverage -- <dir> <n>` | `scripts/merge-db-coverage.ts`: merges the `n` shard reports (`coverage-final.json`) under `<dir>` into `<dir>/merged/`, prints the four totals and fails on another number of reports or a total below `jest.db.config.ts`'s threshold (CI's `test-db` job; Git Issue #131) | the reports |
| `npm run typecheck` | `tsc --noEmit` (TypeScript strict) | as `npm test` |
| `npm run lint` | `eslint .` with `typescript-eslint` `strictTypeChecked`, `no-explicit-any`, `consistent-type-imports` (`eslint.config.js`) | as `npm test` |
| `npm run build` | typecheck, then the Vite SSR build to `dist/` | as `npm test` |

Details that matter:

- Limits for each scenario and for each hook (not each step): `jest.config.ts` sets `testTimeout: 20000`,
  `jest.db.config.ts` 60000. The test pool waits 30 s for a connection (`TEST_CONNECT_TIMEOUT_MS` in
  `test/support/database.ts`), so a Postgres that stalls for some seconds slows a scenario instead of failing it, and
  does not fail the cleanup after it (Git Issue #192). A test file that sets its own limit, with `jest.setTimeout` or
  a `…_TIMEOUT_MS` constant for a hook, sets 60 s or more (`test-limits.service.feature`, section 38). Only
  `CONNECT_TIMEOUT_MS` and `…_CONNECT_TIMEOUT_MS` are waits for a connection and left out.
- `eventually()` (`test/support/database.ts`, for effects the server applies asynchronously) gives up after 3 s, and
  after 30 s under `test:db`, so a stall of Postgres does not fail it (Git Issue #199).
- `test:db` runs in band (one shared database), refuses a non-local
  `DATABASE_URL`, and only creates and drops its own database next to it.
- In `test:db` the API scenarios reuse the `npm test` feature files; `createTestContext` switches to Postgres and
  resets the database before each scenario.
- Local development runs the gates in containers (`env.README.md`, "Local Postgres"): a throwaway `postgres:16`
  container and `node:22-bookworm-slim` with the repository mounted, running
  `npm ci && npm run typecheck && npm run lint && npm run test:coverage && npm run build && npm run test:db`. The local
  CMS stack's Postgres (`127.0.0.1:5711`) must not be used for tests.
- `docs/deploy.md` ("Checking changes locally") adds `bash -n` on `scripts/ci/*.sh` and `actionlint` in Docker.

## 5. CI jobs (`.github/workflows/ci.yml`) [auto]

Triggers: `pull_request` into `main` or `develop` (the same four checks on both) and `push` to `main`
(`workflows.service.feature` checks both triggers). A newer push to the same pull request cancels the older run;
runs on `main` are never cancelled.

| Job | Steps | Environment |
|---|---|---|
| `gates` | `npm ci`, the spec-documents check (on a pull request `git fetch --no-tags --depth=1 origin "$BASE_REF"`, then `npm run specs:check -- --base FETCH_HEAD`, with `--require-stamped` when the base is `main`; on a push to `main` `npm run specs:check -- --require-stamped`; DEVSPEC 34.5), `npm run lint`, `npm run typecheck`, `npm run test:coverage -- --ci` (JUnit and coverage kept 14 days as artifact `test-results`), `bash scripts/ci/boot-check.sh` (`npm run build`, then boots `dist/server.js` on the mock data source and requires 200 from `/health/live` and `/health/ready` and a clean SIGTERM exit; DEVSPEC 34.1), `docker build` of the image (not pushed) | Ubuntu 24.04, Node 22.23.3, no database |
| `test-db-shard` | four jobs, `test-db (shard 1/4)` to `(shard 4/4)`: `npm ci`, `npm run test:db -- --shard="$SHARD/4" --coverageThreshold='{}'` (Jest's shard `i` of 4, coverage threshold off), its `coverage/db/coverage-final.json` kept 3 days as `test-db-coverage-<i>` (a later re-run of `test-db` alone finds fewer than four and fails: use "Re-run all jobs"); `fail-fast: false` | each its own service container `postgres:16.14` (pinned by digest), `DATABASE_URL=postgres://cms:…@localhost:5432/cms` |
| `test-db` | needs `test-db-shard`, always runs, even in a cancelled run (a skipped job reads as a passing check): fails unless every shard succeeded, then `npm ci`, downloads the four reports and runs `npm run test:db:merge-coverage -- coverage/db-shards 4` (the 80% threshold on the merged coverage); the merged report kept 14 days as `test-db-coverage` | Ubuntu 24.04, Node 22.23.3, no database |
| `ci-scripts` | `bash -n` and `shellcheck -x` on `scripts/ci/*.sh` (shellcheck installed pinned and checksum-verified by `scripts/ci/install-ci-tools.sh`) | none |
| `workflows` | `actionlint` (runs shellcheck on every `run:` block) and `zizmor --offline --min-severity=low .github` | none |
| `publish-image` | push to `main` only, after the four checks: build and push `api:<sha>` once | Environment `test`, keyless OIDC |
| `request-test-deploy` | push to `main` only: open the pin pull request on cl-cms-infra-tofu | Environment `test` |

Until Git Issue #131 the Postgres suite ran as one `test-db` job, which set the wait for a pull request (median 21
minutes in the #80 audit, 143 files one at a time, against about 6.7 minutes for `gates`). Split in four, the
expected wait is about 8 minutes: each shard about 6.5 to 7.5 minutes (about 1,118 s of tests split four ways, plus
about 2 minutes of runner start, `npm ci`, global setup and compiling), then about 1 minute for `test-db`'s merge.
That is an estimate from the audit, not a measurement: the shards' real times and the wait are to be measured on the
first CI run of the pull request and recorded here, with the shards' balance (`--listTests` gives 36, 36, 36 and 35
files).

The four check jobs must be green before a merge into `main` or `develop` (constitution; Git Issue #38). GitHub does
not enforce this today: neither branch has branch protection or a ruleset (checked with the GitHub API on 2026-12-14).
`.github/workflows/dev.yml` (`deploy-dev`, manual dispatch) is a placeholder that always fails.
`.github/dependabot.yml` proposes weekly updates of the pinned actions; CI checks them and a person merges.

## 6. Coverage threshold [auto]

Both configs set `coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } }`.
Locally `npm run test:db` checks it on its one run. In CI the threshold is global and no single shard meets it, so
each `test-db-shard` job turns it off on the command line (`--coverageThreshold='{}'`) and `test-db` applies the
same figures, read from `jest.db.config.ts`, to the merged reports (`npm run test:db:merge-coverage`; Git Issue
#131). The merged totals are those of one unsharded run (section 42).

| Suite | Measures | Excludes |
|---|---|---|
| `npm run test:coverage` (`jest.config.ts`) | `src/**/*.ts` | `src/server.ts`, `src/**/__tests__/**`, `src/**/*.repository.postgres.ts`, `src/shared/db/**` |
| `npm run test:db` (`jest.db.config.ts`, report in `coverage/db`) | `src/**/*.repository.postgres.ts`, `src/shared/db/**/*.ts` | `src/**/__tests__/**` |

So `*.repository.postgres.ts` and `src/shared/db/**` are measured only by `test:db`, and everything else only by
`test:coverage`. Postgres code under other names (for example `src/features/library/library.textassets.postgres.ts`
and `src/shared/data/unit-of-work.ts`) is therefore measured on the mock run, not by `test:db`.

---

Sections 7 to 38 list every feature file. Where a table gives a bare file name, it is in
`src/features/<feature>/__tests__/`; the heading gives the folder's scenario total. Columns: **Scenarios** counts
`Scenario` and `Scenario Outline` lines (outlines in brackets); **Runs in**: `test` = `npm test`, `db` =
`npm run test:db`; **R-ids** = PRD requirements the file checks. Behaviour is in the DEVSPEC section of the same name.

## 7. Session and sign-in (R-01) · 97 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `session.api.feature` | 24 (2 outlines) | test, db | R-01 |
| `session.firebase.api.feature` | 23 (4 outlines) | test, db | R-01, R-45 |
| `session.firebase.service.feature` | 17 (5 outlines) | test | R-01 |
| `session.repository.feature` | 7 | test, db | R-01 |
| `session.service.feature` | 26 (3 outlines) | test | R-01 |

Firebase tokens use the test key and fake key server (`test/support/firebase-tokens.ts`); other scenarios sign in with
the mock strategy (`x-mock-user`). `session.service.feature` checks who gets `canAddReviewers` and `canUseReviewAssignments`
with `REVIEWERS_ENABLED` on and off.

## 8. Users and the allowlist (R-01, R-02, R-03, R-05) · 111 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `users.api.feature` | 37 (1 outline) | test, db | R-02, R-03, R-05 |
| `users.directory.service.feature` | 2 | test | R-03 |
| `users.repository.feature` | 28 (1 outline) | test, db | R-03 |
| `users.service.feature` | 41 (1 outline) | test | R-03, R-42 |
| `users.test-seed.service.feature` | 3 | test | R-01 |

Deactivation on removal, the stable id and re-adding the same email are in `users.api.feature`,
`users.service.feature` and `users.repository.feature`. The list's `status` filter (Git Issue #117: `all`,
`deactivated`, the default `active` as before, an unknown value 400, admin only) and each user's `status` and
`deactivatedAt` are in `users.api.feature` (5 scenarios, also on Postgres; the GET of one user, the POST and the PATCH
check the two fields too) and `users.service.feature` (5). The repository contract's deactivation scenario checks that
`findAll` keeps the deactivated row (mock and Postgres).

Reviewer roles (Git Issue #61): the languages a reviewer gets, keeps and loses; `REVIEWERS_ENABLED` off (create, change and
re-add refused, staff untouched, a stored reviewer can still be taken out; the test app has it on, the server's default is
off); tokens gone on becoming a reviewer and on becoming staff again; a change decided on a role that someone else has
just changed (service, and the repository's conditional write on both data sources, with two at once); a deleted language
taken from every reviewer, and one created again under its code giving nobody access; one deleted while it is given
(section 33's `language-references`, both data sources, 20 races). Two admins who demote or remove each other at once leave
one (repository, both data sources, 20 races each), the last admin stays, and someone no longer an admin changes, adds
and brings back nobody (an admin removed while their add is in flight included). A change sent with a role or languages the
user no longer has is a 409, also when the languages are taken away at the same moment. One that does not say which role
the admin saw is a 400 naming the field, and changes nothing, for a role, a note, languages and a manifest (Git Issue #183,
`users.api`); the service's steps send the role the user has unless a scenario says what the admin saw. A manifest's users moved to
another while some of them are changed (201 users, 20 times): every write succeeds, where Postgres refused one before.

A change of access for the audit log (Git Issue #178): the repository contract shows the row a change replaced and the
row it stored, and that of two changes at once one replaces what the other wrote (mock and Postgres); the service shows
which adds and changes gave or took access, from what to what (an add, more languages, another reviewer role, back to
staff), that a note, the same role and the languages in another order did not, that a person added back had none before,
that a removal took away what the person had when it was stored, and that "before" is what the change replaced, not what
was read earlier. The repository contract also shows whom a deleted language was taken from, removed people left out;
`language-references` (section 33) that the language's delete passes it on, and `users.api` and `languages.write.mcp` that
the delete's audit entry names them. The way into the log is in section 47.

## 9. MCP tokens (R-04, R-05) · 41 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `mcp-tokens.api.feature` | 18 (2 outlines) | test, db | R-04, R-05 |
| `mcp-tokens.delegated.service.feature` | 4 | test | R-04, R-39 |
| `mcp-tokens.principal.service.feature` | 7 (3 outlines) | test | R-04 |
| `mcp-tokens.repository.feature` | 7 | test, db | R-04 |
| `mcp-tokens.service.feature` | 5 (1 outline) | test | R-04 |

## 10. Shared auth and access levels (R-02, R-05) [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/shared/auth/__tests__/auth.service.feature` | 6 (1 outline) | test | R-02, R-05 |
| `src/shared/http/__tests__/access.api.feature` | 7 (2 outlines) | test, db | R-02, R-05 (and the twelve routes of the old publishing model, which answer 404, Git Issue #45) |
| `src/shared/http/__tests__/reviewer-access.api.feature` | 4 (2 outlines) | test, db | R-02, R-04, R-59 (every mounted operation and every registered MCP tool tried as each reviewer role; what they reach is the written list; the public writes are listed; a router inside a router fails the listing) |

Session-only refusals of bearer tokens are also checked per feature: `revisions.access.api.feature` (publish, rollback),
`content-items.api.feature` (preview creation), `content-items.delete.api.feature` (version delete), `content-items.cleanup.api.feature` (superseded
removal) and `mcp-tokens.api.feature` (tokens and users). Each of the four writes made session-only by Git Issue #83
has an edit-token and an upload-token refusal that changes nothing, and a session that still succeeds.

## 11. Languages (R-06, R-07, R-08, R-09) · 121 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `languages.order.service.feature` | 1 | test | R-06 (root collation, Git Issue #68) |
| `languages.api.feature` | 37 (4 outlines) | test, db | R-06, R-07, R-08, R-09, R-52 |
| `languages.defaults.db.feature` | 1 | db | R-06, R-44 |
| `languages.mcp.feature` | 7 (1 outline) | test, db | R-06, R-38 |
| `languages.repository.feature` | 10 | test, db | R-06 |
| `languages.service.feature` | 25 (1 outline) | test | R-06, R-07, R-09, R-52 |
| `languages.status.mcp.feature` | 6 (1 outline) | test, db | R-07, R-38 |
| `languages.tools.service.feature` | 6 (1 outline) | test | R-06, R-08, R-38 |
| `languages.write.mcp.feature` | 19 (1 outline) | test, db | R-06, R-08, R-09, R-38, R-64 |
| `src/workflows/__tests__/seed-language-from-template.service.feature` | 9 (1 outline) | test | R-08 |

## 12. Phonics: graphemes, phonemes, sounds and words (R-10, R-11, R-12) · 166 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `phonics.api.feature` | 77 (15 outlines) | test, db | R-10, R-11, R-12 |
| `phonics.library-source.service.feature` | 3 (1 outline) | test | R-10, R-61 (one letter, phoneme or word is read without its whole language, and answers as the language's list does) |
| `phonics.public-audio.api.feature` | 23 (6 outlines) | test, db | R-11 |
| `phonics.registry.repository.feature` | 6 (1 outline) | test, db | R-10 |
| `phonics.repository.feature` | 23 | test, db | R-10 |
| `phonics.seed-ftm.service.feature` | 9 | test | none (the `db:seed:ftm` developer seeder; no PRD requirement) |
| `phonics.service.feature` | 15 (2 outlines) | test | R-10 |
| `phonics.template.service.feature` | 3 | test | R-08 |
| `phonics.usages.api.feature` | 7 | test, db | R-12, R-24 |

## 13. Language library (R-10 to R-15, R-47 to R-49, R-57, R-58) · 527 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `library.adapters.service.feature` | 8 | test | R-10, R-38 |
| `library.api.feature` | 2 | test, db | R-10, R-13 |
| `library.audio.mcp.feature` | 14 (2 outlines) | test, db | R-11, R-38, R-58 (a token's recording is a draft until an editor accepts it; a served one is not removed, Git Issue #83) |
| `library.audio-versions.api.feature` | 10 (3 outlines) | test, db | R-11, R-14, R-58, R-60 (each kind's recordings kept through a replace, a removal and a delete; a token's accepted recording in its owner's name; the note; the uploader for editors only; a snapshot's recordings; a UI text's note refused; Git Issue #39) |
| `library.audio-versions.repository.feature` | 5 | test, db | R-60 (numbers per slot, two units at once, a unit that fails) |
| `library.audio-versions.service.feature` | 21 (3 outlines) | test | R-60 (upload, a served recording nothing recorded, with an accepted draft's sender where one names it, a refused write and one whose commit is in doubt, seen or not, a deleted item, a file the previous image wrote over: whose bytes it holds on either checksum kind, also after the next upload and for a recording from before fingerprints, a file that holds other bytes than an adopted or uploaded recording's checksum says, a letter's order, the sounds a snapshot's letter had that were not kept) |
| `library.detail.api.feature` | 5 | test, db | R-13 |
| `library.image.mcp.feature` | 5 (2 outlines) | test, db | R-11, R-38, R-58 (a token's picture is a draft, Git Issue #83) |
| `library.keys.service.feature` | 5 (2 outlines) | test | R-10 |
| `library.media-drafts.api.feature` | 9 (2 outlines) | test, db | R-05, R-54, R-58 (a token's PUT answers 202 and serves nothing new; the audit entry of an accept or a discard names the draft and the asset, a refused one none; the lists count each item's waiting drafts and filter on them; accept and discard session-only for editors; the draft's file; a token's removal of a served file refused; Git Issue #83) |
| `library.media-drafts.repository.feature` | 8 | test, db | R-58 (one pending draft per slot, a newer one supersedes; a failed unit undoes the insert and the review; delete with the asset; the pending drafts of a language counted per asset) |
| `library.media-drafts.service.feature` | 15 (2 outlines) | test | R-58 (propose, supersede, accept in one unit after checking the asset and the file again, discard, forget; no orphaned file or unreachable draft; the file kept when the commit is in doubt, seen or not) |
| `library.match.service.feature` | 14 (1 outline) | test | R-57 (a reference matched in another language by library key, a sound by its letter and phoneme, missing ones labelled with one pair of slashes around a phoneme, each language's registry and sounds read once; the review: both texts of a pairing, a collision suffix on either side or a slug several target items share needing a choice with its candidates, a choice taken as given; Git Issue #55) |
| `library.module.service.feature` | 2 | test | R-38 |
| `library.projection.service.feature` | 7 | test | R-24, R-12 (syllable and sentence projections and the mock lock, Git Issue #114) |
| `library.provenance.service.feature` | 7 | test | R-66 |
| `library.public-audio.api.feature` | 6 (2 outlines) | test, db | R-11 (public syllable and sentence audio, Git Issue #114) |
| `library.read.api.feature` | 11 (1 outline) | test, db | R-13 |
| `library.read.mcp.feature` | 11 | test, db | R-13, R-38 |
| `library.references.service.feature` | 9 (3 outlines) | test | R-12, R-38 |
| `library.repository.feature` | 14 (1 outline) | test, db | R-10 |
| `library.reviews.api.feature` | 19 (3 outlines) | test, db | R-05, R-13, R-54, R-61 (the routes' roles, history and audit entries; a token's `aiChecked` in its owner's name and nothing else; a replaced recording's new version not reviewed; the state in the list and the detail, and the filter; what marks a letter and a word as changed since their review, and what does not; a review of content that changed since it was read, 409; the history by page, and a deleted asset's; Git Issue #40) |
| `library.reviews.mcp.feature` | 6 | test, db | R-38, R-61 |
| `library.reviews.repository.feature` | 9 | test, db | R-61 (the newest state per asset and recording, for a language and for one asset; pages; a state refused over another, and a deleted asset, in the same write; times in the order of the entries) |
| `library.reviews.service.feature` | 14 (2 outlines) | test | R-61 (who sets what, the required comment, UI text, an asset deleted before or during the check, `changedSince` of an asset and of a recording, an edit between the check and the write) |
| `library.reviews.unit.db.feature` | 1 | db | R-61, R-65 (more reviews at once, each in another write's unit, than the pool has connections) |
| `library.sentences.api.feature` | 12 (1 outline) | test, db | R-10 |
| `library.sentences.audio.api.feature` | 11 (2 outlines) | test, db | R-11, R-12 |
| `library.sentences.repository.feature` | 13 (1 outline) | test, db | R-10 |
| `library.sentences.service.feature` | 2 | test | R-10 |
| `library.service.feature` | 15 | test | R-13, R-61 (a check's reads never ask for reviews, a detail's only for its own asset's; no marker for an asset deleted meanwhile) |
| `library.snapshots.api.feature` | 11 (1 outline) | test, db | R-14, R-42 |
| `library.snapshots.immutable.db.feature` | 1 (1 outline) | db | R-14 |
| `library.snapshots.mcp.feature` | 6 | test, db | R-14, R-38 |
| `library.snapshots.repository.feature` | 19 | test, db | R-14 |
| `library.snapshots.service.feature` | 7 | test | R-14 |
| `library.snapshots.write.mcp.feature` | 5 | test, db | R-14, R-38 |
| `library.sounds.mcp.feature` | 11 (1 outline) | test, db | R-10, R-38 |
| `library.syllables.api.feature` | 9 (1 outline) | test, db | R-10 |
| `library.syllables.audio.api.feature` | 11 (2 outlines) | test, db | R-11, R-12 |
| `library.syllables.repository.feature` | 12 (1 outline) | test, db | R-10 |
| `library.syllables.service.feature` | 2 | test | R-10 |
| `library.template.service.feature` | 4 | test | R-08 |
| `library.uitexts.api.feature` | 19 (2 outlines) | test, db | R-02, R-09, R-13, R-14, R-47 |
| `library.uitexts.mcp.feature` | 6 | test, db | R-15, R-38, R-47, R-48 |
| `library.uitexts.repository.feature` | 10 (1 outline) | test, db | R-09, R-10, R-47 |
| `library.uitexts.review.api.feature` | 10 | test, db | R-05, R-48, R-49 |
| `library.uitexts.service.feature` | 8 (1 outline) | test | R-47, R-48, R-49 |
| `library.unicode.api.feature` | 6 | test, db | R-10, R-41 |
| `library.upsert.apply.mcp.feature` | 17 (1 outline) | test, db | R-15 |
| `library.upsert.busy.mcp.feature` | 2 | test, db | R-15 |
| `library.upsert.gate.service.feature` | 5 | test | R-15 |
| `library.upsert.mcp.feature` | 9 | test, db | R-15 |
| `library.upsert.planner.service.feature` | 2 (1 outline) | test | R-15 |
| `library.upsert.pool.mcp.db.feature` | 4 | db | R-15 |
| `library.upsert.workflow.service.feature` | 2 | test | R-15 |
| `library.usedby.api.feature` | 7 | test, db | R-12 |
| `library.words.service.feature` | 4 | test | R-10 |
| `library.write.graphemes-words.mcp.feature` | 17 (2 outlines) | test, db | R-10, R-38 |
| `library.write.mcp.feature` | 11 (1 outline) | test, db | R-10, R-38 |

UI text (Git Issue #43) has the layers of the other text assets: the repository contract on the mock and on Postgres,
service scenarios on fakes (states, placeholders, the import order, an approval that keeps the update time, the
audit's languages, the app's file), the REST features and the MCP feature. `library.read.api.feature` and
`library.snapshots.api.feature` expect a `ui_text` count.

Media drafts (Git Issue #83): `library.media-drafts.service.feature` holds the rules on fakes (a token's file becomes a
pending draft and the asset keeps its file; a newer draft supersedes and removes the older file; accept checks the
asset and the file again, then marks the draft, points the asset at the file and touches the registry in one unit,
recording a recording as the next version and removing only a picture's old file (Git Issue #39); a failed write leaves the draft pending; discard; deleting the asset forgets its
drafts). `library.media-drafts.repository.feature` runs the table's contract on the mock and on Postgres.
`library.media-drafts.api.feature` keeps the HTTP wiring: the first scenario shows a token's recording not served,
then accepted by a session editor; accept and discard refuse a bearer token and a contributor; the draft's file; a
token's removal of a served file is 403. Letters and their sounds take the same path through MCP
(`library.audio.mcp`, `library.image.mcp`), so the phonics routes add no scenario of their own.

Review states (Git Issue #40): `library.reviews.service.feature` holds the rules on fakes,
`library.reviews.repository.feature` the table's contract on the mock and on Postgres, `library.reviews.api.feature` the
routes, the state on a list item, a detail and a recording, and the filter, and `library.reviews.mcp.feature` the two tools.

Audio versions (Git Issue #39): `library.audio-versions.service.feature` holds the rules on fakes,
`library.audio-versions.repository.feature` the table's contract on the mock and on Postgres, and
`library.audio-versions.api.feature` the wiring of each kind, the routes and the note. `library.repository.feature` shows
that what a letter's audio fingerprint is made of is kept with it, and `library.snapshots.service.feature` that a
snapshot first keeps it for the letters that have none. A language with recordings cannot be deleted: the rule is in
`languages.service.feature`, the answer in `languages.api.feature`, and the table's part, with deletes, recordings
and new reviewers racing, and real uploads to a syllable racing with the delete of its language, in `language-references.repository.feature` (sections 11 and 34). `phonics.seed-ftm.service.feature` expects each
seeded recording in a file of its own. The audio scenarios of `phonics.api`,
`library.syllables.audio.api` and `library.sentences.audio.api` that expected a replaced, removed or deleted recording to
leave the store now expect it to stay.

## 14. Engines and slugs (R-16, R-17, R-22) · 80 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `engines.order.service.feature` | 2 | test | R-16, R-17 (root collation, Git Issue #68) |
| `engines.api.feature` | 35 (1 outline) | test, db | R-16, R-17, R-22 |
| `engines.mcp.feature` | 28 (7 outlines) | test, db | R-16, R-17, R-38 |
| `engines.repository.feature` | 10 | test, db | R-16, R-17 |
| `engines.service.feature` | 5 | test | R-16, R-17 |

## 15. Content items: uploads, versions, packs (R-18, R-19, R-26, R-35) · 247 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `content-items.api.feature` | 22 (1 outline) | test, db | R-19, R-20, R-05 |
| `content-items.backfill.service.feature` | 20 | test | R-18 (one-off `backfill-packs`) |
| `content-items.claims.repository.feature` | 7 | test, db | R-18 |
| `content-items.cleanup.api.feature` | 7 (1 outline) | test, db | R-19, R-05 |
| `content-items.cleanup.service.feature` | 10 | test | R-19 |
| `content-items.delete.api.feature` | 12 (2 outlines) | test, db | R-19, R-05 |
| `content-items.delete.service.feature` | 7 | test | R-19 |
| `content-items.fence.service.feature` | 6 (2 outlines) | test | R-18 |
| `content-items.mcp.feature` | 22 (7 outlines) | test, db | R-19, R-38 |
| `content-items.pack-entries.service.feature` | 15 (6 outlines) | test | R-18 |
| `content-items.pack-rewrites.service.feature` | 5 (3 outlines) | test | R-18 |
| `content-items.package.service.feature` | 4 | test | R-26 |
| `content-items.packs.service.feature` | 24 (3 outlines) | test | R-18 |
| `content-items.pending.repository.feature` | 4 | test, db | R-19 |
| `content-items.provenance.api.feature` | 7 | test, db | R-66 |
| `content-items.public-files.service.feature` | 5 | test | R-19 |
| `content-items.repository.feature` | 10 (1 outline) | test, db | R-18, R-19, R-35 |
| `content-items.service.feature` | 3 | test | R-18 |
| `content-items.uploads.api.feature` | 49 (5 outlines) | test, db | R-18, R-42, R-05 (a contributor signed in gets 403 before the body is read; editors, admins and every `upload` token upload, Git Issue #83) |
| `content-items.uploads.service.feature` | 8 (1 outline) | test | R-18 |

## 16. Previews (R-20) · 40 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `previews.api.feature` | 13 (3 outlines) | test, db | R-20 |
| `previews.draft.api.feature` | 6 (1 outline) | test, db | R-20, R-54 (Git Issue #57: no audit entry holds a preview's token; a changed letter plays, both object stores, the public document and its versions, each revision with its files and provenance, every language's snapshots with their items and the CDN purges are compared before and after; a preview takes no snapshot, Git Issue #58) |
| `previews.draft.service.feature` | 8 (1 outline) | test | R-20 (Git Issue #57) |
| `previews.repository.feature` | 5 | test, db | R-20 |
| `previews.service.feature` | 8 (4 outlines) | test | R-20 |

## 17. Activity library (R-21) · 31 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `activity-library.api.feature` | 11 (2 outlines) | test, db | R-21 |
| `activity-library.service.feature` | 20 (1 outline) | test | R-21 |

## 18. Schema apps and gameplay data (R-22 to R-25, R-56, R-57) · 513 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `apps.order.service.feature` | 2 | test | R-22, R-24 (root collation, Git Issue #68) |
| `apps.activation.api.feature` | 7 (2 outlines) | test, db | R-23, R-42, R-05 (activate and reload refuse an admin's token, Git Issue #83) |
| `apps.admin.mcp.feature` | 24 | test, db | R-22, R-23, R-38 (the admin tools for apps and schema versions, Git Issue #113; no tool activates, and an app's first version is refused, Git Issue #83) |
| `apps.api.feature` | 69 (6 outlines) | test, db | R-22, R-23, R-24 |
| `apps.compile.service.feature` | 14 (4 outlines) | test | R-23, R-25 |
| `apps.content-versions.api.feature` | 27 (2 outlines) | test, db | R-24, R-25 |
| `apps.content-versions.service.feature` | 4 (1 outline) | test | R-24, R-25 |
| `apps.current-document.service.feature` | 5 | test | R-20 (Git Issue #57: a live document resolved again, nothing stored) |
| `apps.definition.service.feature` | 20 (4 outlines) | test | R-23 |
| `apps.drafts.api.feature` | 8 (2 outlines) | test, db | R-05, R-56 (accept and discard: session only, editors; `?draft=true`; a token's delete of a served document; a proposed document through REST; Git Issue #120; a draft summary's `source`, Git Issue #55) |
| `apps.drafts.service.feature` | 20 | test | R-24, R-25, R-56 (a token's writes are pending drafts and adopt nothing; proposed documents; accept checks again; discard; the views; Git Issue #120) |
| `apps.engine-link.api.feature` | 12 (2 outlines) | test, db | R-22 |
| `apps.ftm-public-schema.service.feature` | 3 | test | R-23 |
| `apps.guardrails.service.feature` | 9 | test | R-23 |
| `apps.import.service.feature` | 10 (3 outlines) | test | R-23 |
| `apps.json-schema.service.feature` | 13 (2 outlines) | test | R-24 |
| `apps.language-version.api.feature` | 5 (1 outline) | test, db | R-24, R-56, R-57 (the route: what is missing, 201 with a proposed document's `Location` asking for its draft (read back, 200) and a generated pending draft the public URL does not serve, a dry run with choices, editors only, 400 and 404; Git Issue #55) |
| `apps.language-version.service.feature` | 17 (1 outline) | test | R-56, R-57 (the rules: filled, missing and counted per type, choices, dry run, the target document or a proposed one, a draft for a person too, refusals; the review: every pairing listed, a reference needing a choice listed with its candidates and resolved by one, the target's draft waiting for review named and the superseded one given, a generated draft's summary with its source; Git Issue #55) |
| `apps.large.mcp.feature` | 3 | test, db | R-24, R-38 |
| `apps.mcp.feature` | 22 (11 outlines) | test, db | R-22, R-24, R-38 |
| `apps.mirror.api.feature` | 2 | test, db | R-23, R-44 |
| `apps.outdated.api.feature` | 11 | test, db | R-24 |
| `apps.package.service.feature` | 9 (3 outlines) | test | R-23 (an engine ZIP's `content-schema.json` read strictly: where, size, entry kind, UTF-8, JSON object, U+0000; Git Issue #119) |
| `apps.pattern.service.feature` | 4 (3 outlines) | test | R-23 |
| `apps.proposals.api.feature` | 4 | test, db | R-23 (an app's schema proposal read by anyone signed in, dismissed by an admin, deleted with the app; Git Issue #119) |
| `apps.proposals.repository.feature` | 5 | test, db | R-23 (one proposal per app, replaced; Git Issue #119) |
| `apps.proposals.service.feature` | 13 (1 outline) | test | R-23, R-18 (an upload's schema file becomes a proposal, never a version: proposed, unchanged, unlinked, none, invalid, error; Git Issue #119) |
| `apps.reference-kinds.api.feature` | 5 | test, db | R-11, R-12, R-24, R-25 (syllable and sentence references: resolved, played, outdated, used, delete-protected; Git Issue #114) |
| `apps.reference-port.service.feature` | 2 | test | R-24 (the composed reference port in `src/app.ts`: each kind to its owner, an unknown kind refused by name; review of pull request #134) |
| `apps.references.service.feature` | 6 | test | R-24 |
| `apps.repository.feature` | 49 | test, db | R-22, R-23, R-24, R-56 |
| `apps.schema-fetcher.service.feature` | 17 (5 outlines) | test | R-22 |
| `apps.service.feature` | 15 | test | R-22, R-24, R-05 (a token's first schema version is refused, Git Issue #83) |
| `apps.slice.service.feature` | 11 | test | R-24, R-38 |
| `apps.startup.api.feature` | 11 (1 outline) | test, db | R-23, R-24, R-44 |
| `apps.startup.service.feature` | 6 | test | R-23 |
| `apps.tools.guard.service.feature` | 1 | test | R-38 (the editors' tools never reach the admin methods) |
| `apps.update.service.feature` | 4 | test | R-22, R-23 (the app PATCH with `schema` writes both or neither, Git Issue #71) |
| `apps.versioning.service.feature` | 17 (6 outlines) | test | R-23 |
| `apps.write.mcp.feature` | 27 (8 outlines) | test, db | R-24, R-38, R-56, R-57 |

`apps.ftm-public-schema.service.feature` compares against fixture copies of ftm-cms's schema files in
`__tests__/fixtures/`, not against the ftm-cms repository itself. App schema URLs are answered by the stub schema
server in `test-app.ts`.

Drafts (Git Issue #120): `apps.drafts.service.feature` holds the rules, a token's create, data change and re-resolve
stored as pending drafts the public URL never serves, a newer draft superseding, a token adopting nothing (a document
served as legacy, or the previous release's edit, stays as it is), proposed documents (not listed by default, built
on, deleted, discarded, accepted), the token's refusals (another
language, deleting any document but a proposed one, a legacy app), accept (checked and resolved again, refused when a
letter is gone) and discard, and what the views show. `apps.repository.feature` adds the drafts table's scenarios, run
on the mock and on Postgres: a draft is never a version, writes no reference rows, counts in no schema version and
makes no content ready; a newer pending draft supersedes; proposed documents (stored, listed apart, not counted, not
blocking, refused names, accepted into a content row and first version in one write, refused on accept once a
person's document took the name, discarded, deleted, deleted with their app); accept; discard. The name and count
rules of proposed documents are proved there only, not again in the service feature.
`apps.drafts.api.feature` keeps only the HTTP wiring and a proposed document end to end. `apps.write.mcp.feature`'s
token writes now expect drafts: a create is a proposed document, read with `draft`, the path change building on the
pending draft, and the tools saying so.

## 19. Asset requirements (R-26, R-27) · 98 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `requirements.api.feature` | 13 (13 outlines) | test, db | R-26, R-27 |
| `requirements.check.service.feature` | 10 (2 outlines) | test | R-27 |
| `requirements.gaps.service.feature` | 4 | test | R-27, R-38 |
| `requirements.lists.service.feature` | 29 (3 outlines) | test | R-26, R-27, R-42 |
| `requirements.mcp.feature` | 20 (8 outlines) | test, db | R-27, R-38 |
| `requirements.package.service.feature` | 3 (1 outline) | test | R-26 |
| `requirements.repository.feature` | 6 | test, db | R-26 |
| `requirements.write.mcp.feature` | 13 (3 outlines) | test, db | R-26, R-38 (the admin tools, Git Issue #113) |

`requirements.lists.service.feature` drives the service on the mock repository. `requirements.api.feature` calls all 18
requirements operations through HTTP (both bases): who may call each, the first save in force at once, a later save
waiting for an admin, the revision conflict, refused lists, a dry run that stores nothing, an import that creates
nothing the second time, the 404s that name an unknown engine or book, and the other 404s of a known one.
`requirements.repository.feature` is the store's contract (`requirements.repository.contract.ts`), bound to the mock
repository (`.steps.ts`) and to Postgres (`.db.steps.ts`). `requirements.mcp.feature` compares tool results with real
REST answers (`GET /api/requirements/<slug>`, `.../check`, one admin `POST`); its `requirements_list_missing`
scenarios (spec 086) check the gaps against the REST check, the cap included. `requirements.gaps.service.feature`
runs that tool on a fake check (per-type sums, the cap, a book's app entry).

## 20. Language asset sets (R-28) · 37 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `language-assets.api.feature` | 11 | test, db | R-28, R-61 (a problem found in a letter changes neither the check nor the set) |
| `language-assets.service.feature` | 26 | test | R-28 |

## 21. Language app lists (R-29, R-30) · 97 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `language-apps.api.feature` | 17 (5 outlines) | test, db | R-29, R-30 |
| `language-apps.assemble.service.feature` | 30 (1 outline) | test | R-29, R-53 |
| `language-apps.live-version.service.feature` | 3 (2 outlines) | test | R-29 |
| `language-apps.load.service.feature` | 5 | test | R-29 |
| `language-apps.mcp.feature` | 5 | test, db | R-29, R-38 |
| `language-apps.overrides.db.feature` | 2 | db | R-30 |
| `language-apps.overrides.service.feature` | 9 (1 outline) | test | R-30, R-42 |
| `language-apps.repository.feature` | 10 | test, db | R-30 |
| `language-apps.write.mcp.feature` | 16 (1 outline) | test, db | R-30, R-38 |

Git Issue #124 (`specs/124-apps-tab-manifest-view`): the Apps tab and the language app tools write the language
manifest and nothing else. `language-apps.overrides.service` runs over the language manifests made by the change-over,
with the builder wired to them as in `src/app.ts`: its eleven scenarios of override rows go with the dual write, two are
added (a blank or null title brings the default back; no change writes an old override row) and five are rewritten (an
app not in the list is not found even with an old row; a refused order leaves the manifest; removed and back with the
default title; reset; switching, retitling and ordering). `language-apps.api` loses the two scenarios of rows for apps
whose packs are gone and checks the stored language manifest instead of rows (nine rewritten); `language-apps.write.mcp`
does the same (thirteen rewritten). `language-apps.assemble.service` adds one (a game not in the manifest shows its
default title and no order, whatever an old row says); `language-apps.load.service` builds with each language's
manifest (two rewritten). §46's `game-manifests.expand.db` (the previous image's list) is removed. 3 scenarios added,
14 removed, 29 rewritten.

## 22. v2 file format (R-31) · 42 scenarios [auto]

All pure module checks.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `v2-format.drift.feature` | 4 (2 outlines) | test | R-31 |
| `v2-format.order.service.feature` | 5 (2 outlines) | test | R-31 |
| `v2-format.paths.service.feature` | 13 (9 outlines) | test | R-31 |
| `v2-format.schema.service.feature` | 9 (7 outlines) | test | R-31 |
| `v2-format.writer.service.feature` | 11 (1 outline) | test | R-31 |

## 23. v2 file generation (R-31, R-32) · 44 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `v2-publish.determinism.service.feature` | 4 | test | R-31, R-32 |
| `v2-publish.errors.service.feature` | 9 (3 outlines) | test | R-31 |
| `v2-publish.generate.service.feature` | 31 (5 outlines) | test | R-28, R-31, R-32 |

## 24. Revisions: publish, preview, history, rollback (R-05, R-32, R-33, R-34, R-38) · 200 scenarios [auto]

The v2 (current) publish model.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `revisions.access.api.feature` | 13 (6 outlines) | test, db | R-05, R-32, R-34 |
| `revisions.api.feature` | 18 | test, db | R-32 |
| `revisions.diff.service.feature` | 10 | test | R-33 |
| `revisions.history.api.feature` | 9 (3 outlines) | test, db | R-34 |
| `revisions.mcp.feature` | 9 | test, db | R-32, R-33, R-38 |
| `revisions.preview.api.feature` | 13 | test, db | R-33 |
| `revisions.provenance.service.feature` | 5 | test | R-66 |
| `revisions.references.service.feature` | 5 | test | R-19 |
| `revisions.repository.feature` | 20 | test, db | R-32, R-34, R-42 |
| `revisions.rollback.api.feature` | 13 (1 outline) | test, db | R-34 |
| `revisions.service.feature` | 60 (2 outlines) | test | R-28, R-32, R-34 |
| `revisions.snapshot.service.feature` | 4 | test | R-32 |
| `revisions.start.service.feature` | 5 | test | R-32 |
| `revisions.tools.service.feature` | 7 | test | R-32, R-33, R-38 |
| `src/shared/cdn/__tests__/cloudflare-cdn-purger.service.feature` | 9 (5 outlines) | test | R-32 |

The publish and rollback scenarios use the recording purger in `test-app.ts` (what was asked, and a failure switch). The
Cloudflare purger (Git Issue #49) is checked in `src/shared/cdn/__tests__/` with a fake HTTP function: a missing
setting, the request, batches of 100, a refused request, an answer that is not a success, no answer in time, and the
token in no error, and the start-up warning when only one of the two Cloudflare settings is set. The zone id's rule is in
`src/config/__tests__/`. Nothing calls Cloudflare.

A publish or rollback whose files are written but whose revision cannot be recorded (Git Issue #71) is checked in
`revisions.service.feature` only, where the repository's record can be made to fail; the API harness cannot. The
rollback scenario asserts the message "The files of revision 1 were put back, but the rollback could not be
recorded. Roll back to revision 1 again to record it.", that it does not mention "Publish again", and that rolling
back to revision 1 again records revision 4; the publish scenario asserts "Publish again to record it."

A rollback to the live revision (Git Issue #182): `revisions.service.feature` accepts it after a publish that was not
recorded, a rollback that was not recorded and a publish that stopped part-way (each time the live revision's stored
files are back under the new number), after an attempt past the 10-minute limit and after one that wrote nothing; a
language file only the failed publish wrote stays in the bucket and the restored index does not list it; it
refuses it as `ROLLBACK_TARGET_LIVE` with nothing attempted after it and as `PUBLISH_RUNNING` while an attempt runs.
`revisions.rollback.api.feature` accepts it over HTTP, on the mocks and on Postgres, after a publish that stopped
part-way, and keeps the scenario of the refused live target.

No snapshot after a failed publish (Git Issue #58): `revisions.service.feature` fails a write, takes the publish over before it
is recorded and fails the record, and each time the library keeps no snapshot; one that cannot be kept leaves its language
out with a warning. `library.snapshots.repository.feature` holds `capture` and `keep` on the mock and on Postgres (nothing
stored before `keep`, nothing left by a unit that fails, a failed `keep` undone alone, also when the insert itself is
refused, and a newer library taken by hand meanwhile staying the latest), and `revisions.repository.feature` a
finish undone with its unit. That a published language stays undeletable once emptied, with the refusal's wording, is in
`content-items.provenance.api.feature` (section 15) and `languages.service.feature` (section 11).

## 25. Manifests, old model (R-36)

Removed with `/api/manifests` (Git Issue #45). What holds now: `access.api.feature` (section 10) and
`old-model.db.feature` (section 34).

## 26. Publishing and delivery status, old model (R-37)

Removed with `/api/publishing` (Git Issue #45), as section 25.

## 27. MCP server (R-02, R-38) · 126 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `mcp.authenticate.service.feature` | 2 | test | R-04, R-38 |
| `mcp.authorization.mcp.feature` | 7 (1 outline) | test, db | R-02, R-04, R-38 |
| `mcp.contract.feature` | 14 | test | R-38 |
| `mcp.dependencies.feature` | 3 (1 outline) | test | R-38 |
| `mcp.errors.service.feature` | 34 (3 outlines) | test | R-38, R-41 |
| `mcp.guard.api.feature` | 7 (1 outline) | test, db | R-04, R-38 |
| `mcp.http.api.feature` | 20 (3 outlines) | test, db | R-04, R-38 |
| `mcp.ratelimit.api.feature` | 16 (1 outline) | test, db | R-38 |
| `mcp.registry.service.feature` | 11 (2 outlines) | test | R-38 |
| `mcp.server.service.feature` | 7 | test | R-38 |
| `mcp.wiring.mcp.feature` | 4 | test, db | R-38 |
| `mcp.writebucket.api.feature` | 1 | test, db | R-38 |

`mcp.wiring.mcp.feature` also shows a tool's input holding U+0000 refused as `VALIDATION` before the tool runs, with
nothing stored (`languages_create`, Git Issue #149).

`mcp.contract.feature` is a guard: each registered tool needs an entry in `docs/mcp-tools.md` (76) and a scenario
tagged `@tool:<name>`, and the reverse; with `REVIEWERS_ENABLED` off only the three review assignment tools are missing, and the
catalogue gives both numbers (Git Issue #62); no tool may promote, demote, publish, upload a pack, reload a schema or activate a schema version (Git Issue #83), and
only `admin` tools write schema apps (Git Issue #113). The `admin` level (an `edit` token whose owner is an admin)
is checked in `mcp.registry.service` (who sees what), `mcp.errors.service` (an admin tool is `FORBIDDEN` to a user's
token, like a missing name), `mcp.authorization.mcp` (a user's token refused every admin tool; a demoted admin loses
them on the next call), `mcp.http.api` (a deactivated admin's token is 401 for an admin tool, which does not run), `mcp.authenticate.service` and `mcp-tokens.principal.service` (the owner's role next to the
capped one).

## 28. Claude connector OAuth (R-39) · 62 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `mcp-oauth.api.feature` | 18 (2 outlines) | test, db | R-39 |
| `mcp-oauth.flow.api.feature` | 8 (1 outline) | test, db | R-39 |
| `mcp-oauth.repository.feature` | 9 | test, db | R-39 |
| `mcp-oauth.service.feature` | 27 (5 outlines) | test | R-39 |

`mcp-oauth.api.feature` shows U+0000 refused in each endpoint's own shape: a registration (`invalid_client_metadata`),
a token request form (`invalid_request`) and the authorize request (the 400 page), where it used to answer 500 on
Postgres (Git Issue #149).

## 29. Game developer spec (R-40) · 32 scenarios [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `developer-spec.api.feature` | 6 (2 outlines) | test, db | R-40 |
| `developer-spec.mcp.feature` | 6 (1 outline) | test, db | R-40, R-38 |
| `developer-spec.samples.feature` | 9 (1 outline) | test | R-40, R-31 |
| `developer-spec.service.feature` | 11 (3 outlines) | test | R-40 |

`developer-spec.samples.feature` builds the test app on the fixtures, runs the pack backfill and a Publish through the
API, and compares the content store's files with the samples in `docs/game-developer-spec/parent-app-samples/` (parsed
JSON; bytes for the pack file). It also checks the samples with the v2 validator, a pack file against its manifest
entry, each sample block shown in `parent-app-contract.md`, and the page's checksum sample (the pack file's exact
bytes in a `<!-- bytes: … -->` block, with its size, MD5 and SHA-256). A drift fails naming the file;
`UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples` rewrites the samples, then fails on purpose (and is
refused when `CI` is set), so an update run never passes as a check.

The document versions are pinned by scenarios: `game-developer-spec` 2.3 in `developer-spec.service.feature`,
`developer-spec.api.feature` and `developer-spec.mcp.feature`; `parent-app-contract` 1.3 in the service and MCP files
(Git Issue #121 pull request 3 moved them from 2.2 and 1.1, Git Issue #122 the contract to 1.3, with no sample
change).

## 30. Health checks (R-45) [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/health/__tests__/health.api.feature` | 8 (1 outline) | test, db | R-45 |

## 31. HTTP layer: errors, contract, logging, limits (R-02, R-05, R-11, R-18, R-41, R-45) [auto]

Files in `src/shared/http/__tests__/`; `access.api.feature` is in section 10.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `origin.api.feature` | 9 (3 outlines) | test, db | R-45, R-05 (the `Origin` check with the request's scheme, and the `Sec-Fetch-Site` allow-list without an `Origin`, Git Issue #68) |
| `contract.feature` | 17 (4 outlines) | test | R-41, R-05 |
| `cors-and-security.api.feature` | 13 (1 outline) | test, db | R-45 |
| `error-handling.service.feature` | 15 | test | R-41 |
| `logging.api.feature` | 13 (7 outlines) | test, db | R-45 |
| `logging.db.feature` | 1 | db | R-45 |
| `logging.service.feature` | 20 (11 outlines) | test | R-45 (an MCP tool name kept readable in the `tool` field, Git Issue #55) |
| `media-types.service.feature` | 2 (2 outlines) | test | R-11 |
| `multipart.service.feature` | 7 | test | R-11, R-18, R-41 |
| `nul.api.feature` | 6 | test, db | R-41 |
| `nul.service.feature` | 5 (3 outlines) | test | R-41 |
| `rate-limit.api.feature` | 7 | test, db | R-45, R-20 (a draft preview's gameplay document has its own limit, Git Issue #57) |

`contract.feature` compares the mounted app with `docs/openapi.yaml`: every mounted route documented and the reverse,
security per access level, session-only guards, `x-roles` against the mounted `requireRole`, a `400` on every
operation with a path parameter, the MCP mount when `MCP_ENABLED=false`, the review assignment mount with
`REVIEWERS_ENABLED` on and off (the same routes, each documenting its 404, Git Issue #62), and the `Error` schema's code enum against
the codes the API sends, both ways: every code sent is listed and every code listed is sent (Git Issue #110, in place
of the revisions codes alone). The codes are read from every file under `src/` outside the `__tests__` folders (the
first string an error's constructor or the error handler's `envelope` gets) and from the error handler's own codes;
an outline checks that the search finds a code in any quotes, after a status number or variable, over several lines and
in the handler's `envelope`, and finds nothing where no code is written. Every key of the document must be an OpenAPI or
JSON Schema keyword (Git Issue #172): a description cut at an unquoted comma leaves a stray key; an outline checks that
the search finds one, and leaves quoted texts, our own names and example data alone. A key without a value is found too
(a stray key that is itself a keyword, one for data such as `default` included, though not a written `default: null`,
Git Issue #178; or one among our own names), and a description or summary cut at an unquoted
` #` or with a bracket or backtick left open (Git Issue #171), each with rows for what it finds and what it leaves alone
(a half-open range among the latter, Git Issue #178).

U+0000 (Git Issue #149): `nul.service.feature` proves the rule once, on the helper: it finds the character in strings
and keys at any depth, names each place relative to the value (at most 20, in document order), lets other control
characters through, and checks a value nested 100 000 levels deep without running out of stack; on the middleware, the
URL path is refused only for an escaped NUL (`%00`, while `%2500`, the text `%00`, passes). `nul.api.feature`
proves the REST wiring: a body field (and nothing is created), a body under `/api/apps`, which its mount's own parser
reads (so the check must come after it), a query value, the URL path and an upload's multipart text field (`POST
/api/content-items`) answer `400 VALIDATION_ERROR` with the part and the places, and the access guard answers first. Under `npm run test:db` these run on Postgres, where a NUL used to answer 500. A multipart body is
not parsed before its route, so `multipart.service.feature` proves its rule: a text field or a file name holding
U+0000 is refused, naming the field, and no temporary file remains. MCP's and OAuth's wiring is in sections 27 and 28.

Database errors in the log (Git Issue #149): `logging.service.feature` builds one from the real classes (drizzle's
`DrizzleQueryError` around a pg `DatabaseError` with a table, column, constraint, detail and hint) and finds only the
name and codes in its fields and in any log field it is placed in; the older scenario with a fake shape stays.
`logging.db.feature` logs a query that really fails on Postgres and finds its SQLSTATE code and not its parameter.

`media-types.service.feature` checks the picture signatures (PNG, JPEG, WebP) next to the audio ones (Git Issue #149);
the 415 is wired once in `phonics.api.feature` and once in `library.image.mcp.feature` (a row of its refusal outline).

## 32. Configuration and environment (R-01, R-45) · 90 scenarios in `src/config/__tests__/` [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `app-options.service.feature` | 12 (3 outlines) | test | R-45 |
| `env-docs.feature` | 12 | test | R-45 |
| `env.service.feature` | 66 (27 outlines) | test | R-01, R-45 |

`env-docs.feature` is a guard: every variable the server reads must be in `.env.example` and annotated, nothing
active there may be unread, and the documented local setup must use containers on local-only ports.

## 33. Shared data layer (R-09, R-12 to R-15, R-28, R-30, R-44) · 51 scenarios in `src/shared/data/__tests__/` [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `batch-writes.repository.feature` | 11 (1 outline) | test, db | R-15, R-44 |
| `collation.service.feature` | 2 | test | R-13 |
| `file-bytes.service.feature` | 1 (1 outline) | test | R-28 |
| `fingerprint.service.feature` | 8 | test | R-14 |
| `language-delete-dependents.db.feature` | 1 | db | R-09, R-30 |
| `language-references.repository.feature` | 18 | test, db | R-09, R-59, R-61 (a deleted language takes its reviews), R-65 (and its assignments) |
| `reference-guard.repository.feature` | 5 (3 outlines) | test, db | R-12 (words, graphemes and sounds; syllables and sentences since the review of pull request #134: refused when referenced, a save after the delete refused, the delete-save race, 13 tests per data source) |
| `repositories.db.feature` | 1 | db | R-44 |
| `repositories.service.feature` | 4 (1 outline) | test | R-44, R-52, R-64 |

## 34. Database, migrations and operator commands (R-10, R-18, R-44, R-45, R-50) · 331 scenarios in `src/shared/db/__tests__/` [auto]

Every step file here runs in `test:db`; the non-`.db.` ones also run in `npm test`.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `backfill-packs.db.feature` | 8 (1 outline) | db | R-18 |
| `backfill-packs.service.feature` | 2 (2 outlines) | test, db | R-18 |
| `cli.service.feature` | 28 (9 outlines) | test, db | R-44 |
| `client.db.feature` | 10 | db | R-44 |
| `copy-bundle.service.feature` | 10 (1 outline) | test, db | R-50 |
| `copy-commands.service.feature` | 13 (4 outlines) | test, db | R-50 |
| `copy-export.service.feature` | 24 | test, db | R-50 |
| `copy-load.service.feature` | 39 (3 outlines) | test, db | R-50 |
| `copy-plan.service.feature` | 14 (2 outlines) | test, db | R-50 |
| `copy-verify.service.feature` | 15 | test, db | R-50 |
| `copy.db.feature` | 8 | db | R-50 |
| `client.service.feature` | 8 | test, db | R-44 |
| `deployment.service.feature` | 2 (2 outlines) | test, db | R-44 |
| `local.service.feature` | 4 (3 outlines) | test, db | R-44 |
| `migrations.service.feature` | 18 (6 outlines) | test, db | R-44 |
| `old-model.db.feature` | 1 | db | R-36, R-37 (the tables `manifests` and `publishing_state` keep their rows through language, engine and content item changes and a restart) |
| `register-library.db.feature` | 12 (1 outline) | db | R-10, R-44 |
| `register-library.service.feature` | 2 (2 outlines) | test, db | R-10, R-44 |
| `registry.db.feature` | 3 | db | R-10 |
| `rollback.db.feature` | 60 (1 outline) | db | R-44, R-47, R-52, R-55, R-23 (the down of 0040, Git Issue #119), R-56, R-58 (the down of 0043, Git Issue #83), R-59 (the down of 0044, Git Issue #61), R-60 (0045's backfill and down, Git Issue #39), R-61 (the down of 0047, Git Issue #40), R-64 (the down of 0048, Git Issue #65), R-65 (the down of 0049, Git Issue #62), R-66 (the down of 0050, Git Issue #58) |
| `rollback.service.feature` | 11 (3 outlines) | test, db | R-44 |
| `rows.service.feature` | 3 | test, db | R-44 |
| `scripts.db.feature` | 22 (4 outlines) | db | R-44 |
| `startup.db.feature` | 4 | db | R-44, R-45, R-52 |
| `startup.service.feature` | 10 (6 outlines) | test, db | R-44, R-45 |

The migration round-trip: `migrations.service.feature` checks in `npm test` that every committed migration has a valid
down in `drizzle/down/` (guards, `-- irreversible:` notes, adversarial downs) and that the journal is in order, so that two
branches' migrations merged out of order fail (Git Issue #61: `idx`, the number in the file name, `when`, each snapshot following the one before), and that the schema code and the last snapshot agree, so that
`npm run db:generate` would write no migration while the old model's tables wait for their export (Git Issue #45). `rollback.db.feature` proves on Postgres
that every migration rolls back to the previous schema and applies again (up, down, up), that rolling everything back
empties the schema, and that guarded downs need `--allow-data-loss` once their objects hold data (the seed's MCP
tokens store an end, so scenarios that roll a seeded database back past `0034_session-token-expiry` without the flag
clear those ends first). A written draft makes `0041_content-drafts` need the flag (Git Issue #120).
Any recording makes `0045_audio-versions` need it; another scenario stores recordings as the previous image does and shows
what the migration makes of them (Git Issue #39). A recorded change of access makes `0046_audit-user-access` need it, an
entry without one does not (Git Issue #178).
Any review makes `0047_asset-reviews` need it (Git Issue #40).
`scripts.db.feature` covers `db:migrate`, `db:seed`, `db:reset`, `db:status`, `db:rollback`, the deployment marker and
the local-only refusals.
How a command's failure reads (Git Issue #152): `startup.service` shows which failures are the database's own and get
its description (a SQLSTATE, a network code, a connect timeout wrapped by the query builder, drizzle's query error
around a connection closed without a code) and which keep their own message (`EACCES`, `ENOENT`, `EPERM`, a Node
`ERR_` code, an error wrapping one with no database code, a value that is not an error); `cli.service` shows
`copy-export` failing to create its bundle folder with its own message, not "database error".

The content copy (R-50): the `copy-*.service` scenarios run export, load and verify on in-memory tables, memory object
stores and temporary bundle folders, so every refusal of `copy-load` (bundle checksums, `--deployment`, the source's
own deployment, stores not meant for the target, a missing API base, schema head, a non-empty target, a conflicting
file, a held lock, a failed insert) is shown to write nothing; a failed file write is shown to leave every table empty
and every file written before the row transaction starts; the verify finds a changed row by its digest; the load
moves the URLs the API made, in every document version, to the target's API base and nothing else, and refuses the
source's base, a missing `--api-base` on a marked target, local folders for stores the source kept in GCS and a present
file with another content type or Cache-Control; the export reads its head and marker inside its snapshot (Git Issue
#105 and the review of #106). After the review nits of #106: a public file with no Cache-Control in a GCS store is a
conflict and a `local` store does not compare Cache-Control (`copy-load`); an `--api-base` that is not the target's
`PUBLIC_API_BASE` is refused with exit 5 in the load and the verify, marked target or not, and a trailing `/` does not
count (`copy-load`, `copy-verify`, `copy-commands`); the export warns about typed links under the source's base, but
not about another host or a language left out (`copy-export`). After the review of #108: the source's base is refused
with its host in capitals or an explicit `:443` (`copy-load` outline, `copy-verify`), an `--api-base` that differs
from `PUBLIC_API_BASE` only in its host's case passes (`copy-load`), and the export's last line counts the typed link
warnings, a capitalised host with `:443` included (`copy-export`). After its second review: the source's base under
`http://` is refused too (a row of the `copy-load` outline), the settings' spelling of the base is written, a user
name and password in `--api-base` never reach a document and are refused without `PUBLIC_API_BASE` (`copy-load`),
and a load and a verify given the base in different spellings agree (`copy-verify`). After its third review:
`--api-base` refuses a user name, password, query or fragment, and its message never shows the password
(`copy-commands`); the load refuses credentials in `--api-base` even with `PUBLIC_API_BASE` set, without showing
them (`copy-load`, replacing the second review's scenario); `PUBLIC_API_BASE` refuses the same three kinds of value
(three rows of an `env.service` outline). The recordings of Git Issue #39: rows of a language that no longer exists are
left behind and reported, and an earlier recording's missing file is a warning where a served one's is refused
(`copy-export`, `copy-verify`). `copy-plan.service` fails when a
schema table is neither moved nor left behind. `copy.db.feature` puts a row in every moved table
(`__tests__/copy-db-rows.ts`, typed Drizzle inserts) and checks the Postgres port (exact round trip, counters,
rollback, lock, one read snapshot, UTC reads) and the three commands end to end between two databases (with the
export's typed-link warning and a verify refused for another `PUBLIC_API_BASE`), in `test:db` only.

## 35. Runtime, container and CI scripts (R-40, R-44, R-45) · 131 scenarios in `src/shared/runtime/__tests__/` [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `boot-check.service.feature` | 11 (1 outline) | test | R-45 |
| `container.service.feature` | 7 | test | R-45, R-40 |
| `coverage-merge.service.feature` | 11 (2 outlines) | test | R-45 |
| `data-source.service.feature` | 5 | test | R-44 |
| `deploy-scripts.service.feature` | 14 (2 outlines) | test | R-45 |
| `env-file.service.feature` | 8 | test | R-45 |
| `install.service.feature` | 2 (1 outline) | test | none (constitution: clean install without C++ build tools) |
| `shutdown.service.feature` | 6 | test | R-45 |
| `spec-docs.service.feature` | 55 (6 outlines) | test | none (constitution: Living Specs, "Numbers at merge") |
| `vm-env.service.feature` | 2 | test | R-45 |
| `workflows.service.feature` | 10 | test | R-45 |

`deploy-scripts.service.feature` runs `scripts/ci/publish-image.sh`, `publish-image-once.sh` and
`request-test-deploy.sh` under bash with stand-in commands. `boot-check.service.feature` runs
`scripts/ci/boot-check.sh` with stand-in `npm`, `node` (a server that waits for SIGTERM) and `curl`: success, a server
still starting, the port setting, a server that exits at start-up, a server that exits by itself after both checks,
one that ignores SIGTERM (killed after `BOOT_CHECK_STOP_SECONDS`), readiness that never answers 200, a failed build,
an unclean shutdown, invalid settings and a port above 65535. The real boot runs in the `gates` job and by hand
(section 40).
`workflows.service.feature` reads `.github/workflows/*.yml` (`ci.yml` runs on pull requests into `main` and `develop`
and on push to `main`, publish only on push to `main` after every check, keyless,
`dev.yml` fails closed, `gates` runs the boot check instead of a plain build, and since Git Issue #131 the Postgres
tests run as the matrix `test-db-shard` over shards 1 to 4, each with its own `postgres:16.14` service, its shard
passed to Jest with the threshold off and its report kept 3 days, while `test-db` needs the shards, always runs,
fails first unless every shard succeeded and runs the merge for 4 reports). `coverage-merge.service.feature` checks
`scripts/coverage-merge.ts` with reports it writes: two shards' reports of the same file add up, a total at the
threshold passes, totals below it fail naming each metric, a file one shard never loaded (all zeros) counts as covered
when another shard covers it, any other number of reports is refused, an earlier merge's report (in `merged/`) is not
counted, the threshold is `jest.db.config.ts`'s, and the `test:db` script is unchanged. It also runs the entry
`scripts/merge-db-coverage.ts` as the npm script does (tsx): a missing or non-integer count and 3 reports of 4 exit 1
without writing `merged/`, and a passing merge exits 0 and writes `merged/coverage-final.json`.
`spec-docs.service.feature` (Git Issue #137) builds a small repository in a temporary folder with this repository's
settings (`scripts/spec-docs.config.ts`): the counts taken from the code; a wrong, stale or missing count row fails the
check; counts not checked while a TESTSPEC fragment is pending; each section table's row counts and `· N scenarios`
headings written from the code (`Example:` and `Scenario Template:` counted, a `· 1 scenario` heading read), a wrong
one named with both values, a feature file with no row or two rows, a row naming no file and a base name two files
share refused; one fragment, two fragments for one document and a fragment of several lines stamped (next version,
Status note, date, change-log lines in issue order, the stamped document's trace targets only, fragments removed);
a section 42 fragment dated and put at the top of section 42, refused without a change-log line or when malformed;
counts that would change with no TESTSPEC fragment refused; the next version (`v0.9` → `v0.10`); a second stamp
changes nothing; only the owned lines change; malformed fragments and Status lines, CRLF line endings, a sentence
ending with `?` and a bad date refused with what to do and nothing written; the configured step-file runs equal what
`jest --listTests` lists for each config. It runs the entry `scripts/specs.ts` as the npm scripts do (tsx): usage
errors, a dry run that writes nothing, stamp then check, a wrong count, a malformed fragment, `--require-stamped` (a
fragment left fails, counts always checked, the README alone passes), the branch's own fragments (another issue's
refused unless `--all`, a branch name with no issue refused), the date in UTC under two time zones, only tracked
files counted, no git repository and no `git` on the PATH (both refused with what to do), and, in a temporary git
repository, a Status line or change log edited by hand on a branch with fragments, in a document with or without a
fragment (fails against the base), a branch under the old rule (passes) and an unknown base. Its acceptance
scenario builds two branches from `develop` in a temporary git repository, each changing the DEVSPEC and the
TESTSPEC with fragments (a section 42 entry among them), a feature file and its row in a different section table;
each merges `develop`, is stamped and merges into `develop` with no conflict: the DEVSPEC ends two versions up with
both lines, both rows and headings carry the counted values and section 42 starts with both entries. It needs `git`
(the gate container installs it: `env.README.md`). `workflows.service.feature` also checks that `gates` runs
`npm run specs:check -- --base FETCH_HEAD` after fetching the base, and `--require-stamped` when the base is `main`
and on a push to `main`. `container.service.feature` reads the `Dockerfile` and `.dockerignore`; it does not build the
image (the `gates` job does).

## 36. Storage and ZIP reading (R-11, R-18, R-31) [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/shared/storage/__tests__/content-store.service.feature` | 6 (2 outlines) | test | R-18, R-31 |
| `src/shared/storage/__tests__/gcs-object-store.client.service.feature` | 3 | test | R-18 |
| `src/shared/storage/__tests__/gcs-object-store.service.feature` | 17 | test | R-11, R-18 |
| `src/shared/storage/__tests__/object-store.service.feature` | 17 (12 outlines) | test | R-11, R-18 |
| `src/shared/zip/__tests__/zip-reader.service.feature` | 9 (1 outline) | test | R-18 |

## 37. Shared utilities: state machine and JSON pointers (R-07, R-24, R-38) [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/shared/state-machine/__tests__/state-machine.service.feature` | 14 (1 outline) | test | R-07 |
| `src/shared/state-machine/__tests__/state-machine.tools.service.feature` | 14 | test | R-07, R-38 |
| `src/shared/__tests__/json-pointer.service.feature` | 12 (8 outlines) | test | R-24, R-38 |

## 38. Architecture guard [auto]

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/__tests__/architecture.feature` | 4 (2 outlines) | test | none (constitution Principle I; serves PRD goal G5) |
| `test/support/__tests__/test-server.service.feature` | 9 (1 outline) | test | none (test support; Git Issues #192, #199) |
| `test/support/__tests__/test-limits.service.feature` | 3 (1 outline) | test | none (test support; Git Issues #192, #199) |

Checks: a composition root per feature; no imports of another feature's internals, from code, shared files or tests.
`test-server.service.feature` checks the tests' own servers: a context's server listens on 127.0.0.1 only and is
closed once the context is disposed of, a port another program holds on 127.0.0.1 is refused and not shared, an
app without a context is served for one exchange, a 401 sent before a 9 MB body is read arrives, and no test file goes around the shared server (section 3).
`test-limits.service.feature` checks the Postgres suite's time limits and `eventually()`'s (section 4).

## 39. Requirement coverage [auto]

"Not automated" means no test in this repo checks it. Section numbers point into this document.

| R-id | Where it is tested |
|---|---|
| R-01 | §7 session (Firebase and mock sign-in, allowlist re-check, 14-day expiry and hourly renewal in `session.service`, `session.api`, `session.repository`); `users.test-seed.service.feature`; `env.service.feature` (auth modes) |
| R-02 | §10 `auth.service`, `access.api` (contributors refused on editor-only operations); per-feature 403 scenarios; `contract.feature` (`x-roles`); `mcp.authorization.mcp.feature` |
| R-03 | §8 `users.*` |
| R-04 | §9 `mcp-tokens.*` (90-day end in `.service`, `.principal`, `.api`; unique hash in `.repository`); `mcp.guard.api`, `mcp.authenticate.service`; what `upload` allows: `library.audio.mcp`, `library.image.mcp`; the admin level (Git Issue #113): `mcp-tokens.principal.service`, `mcp.authorization.mcp`, `mcp.registry.service`, `mcp.errors.service`, and the REST 403 to an admin's `edit` token in `apps.admin.mcp`; a deactivated admin's token refused in `mcp.http.api` |
| R-05 | `revisions.access.api`, `content-items.api` (previews), `content-items.delete.api`, `content-items.cleanup.api`, `mcp-tokens.api` (tokens and users), `auth.service`, `contract.feature`; `library.uitexts.review.api` (approving UI text needs a signed-in session); `library.media-drafts.api` (media draft accept and discard), `apps.activation.api` (activate and reload), `apps.service` and `apps.admin.mcp` (no token activation or first version), `content-items.uploads.api` (a contributor signed in cannot upload; tokens can), Git Issue #83 |
| R-06 | §11 `languages.*` |
| R-07 | §11 `languages.api`, `languages.service`, `languages.status.mcp`; §37 state machine |
| R-08 | §11 `languages.api`, `languages.write.mcp`, `languages.tools.service`; `seed-language-from-template.service.feature`; template ports in phonics and library |
| R-09 | §11 `languages.api`, `languages.service`; `language-references`, `language-delete-dependents.db`; `library.uitexts.api` and `.repository` (a language with UI text) |
| R-10 | §12 phonics; §13 library writes, keys, repositories; `register-library.*`, `registry.db` |
| R-11 | `phonics.api`, `phonics.public-audio.api`; `library.*.audio.api`, `library.public-audio.api` and `apps.reference-kinds.api` (public syllable and sentence audio, Git Issue #114), `library.audio.mcp`, `library.image.mcp`; `media-types.service` (picture signatures too, Git Issue #149), `multipart.service`; object store |
| R-12 | `phonics.usages.api`, `library.usedby.api`, `library.*.audio.api` (usages), `library.references.service`, `reference-guard` (syllables and sentences too, review of pull request #134); `apps.reference-kinds.api` (usages and the `REFERENCED` guard of syllables and sentences, Git Issue #114) |
| R-13 | `library.read.api`, `library.detail.api`, `library.read.mcp`, `library.service`, `collation.service`; `library.uitexts.api` (UI text in the lists and the summary). The web app's current-language choice: web repo |
| R-14 | `library.snapshots.*`, `fingerprint.service`; `library.uitexts.api` (UI text in snapshots) |
| R-15 | `library.upsert.*`, `batch-writes`; `library.uitexts.mcp` (`ui_text` in the bulk write) |
| R-16 | §14 `engines.*` |
| R-17 | §14 `engines.*` |
| R-18 | §15 uploads, packs, claims, fence; `zip-reader`, object and content stores; `backfill-packs.*` |
| R-19 | §15 `content-items.api`, `.delete.*`, `.cleanup.*`, `.pending.repository`, `.public-files`, `.mcp`, `.repository` (`deleteUnpinned`); `revisions.references`; §46 `game-manifests.pin-lock.db` |
| R-20 | §16 `previews.*`. The sandbox's effect in a real browser: not automated |
| R-21 | §17 `activity-library.*` (API only; there is no web screen) |
| R-22 | `apps.engine-link.api`, `engines.api` (schema), `apps.api`, `apps.schema-fetcher.service`, `apps.mcp`, `apps.update.service`, `apps.repository` (the change with a version, Git Issue #71); `apps.admin.mcp` (create, change and delete through MCP, Git Issue #113) |
| R-23 | §18 `apps.definition`, `.versioning`, `.import`, `.compile`, `.guardrails`, `.pattern`, `.activation.api`, `.ftm-public-schema`, `.startup.*`; `apps.admin.mcp` (check, import, save and activate through MCP, Git Issue #113); the schema file of an engine upload as a proposal (Git Issue #119): `apps.package`, `apps.proposals.*`, `content-items.package`, `content-items.uploads.api`. The builder UI: web repo |
| R-24 | §18 `apps.api`, `.content-versions.*`, `.references`, `.outdated.api`, `.json-schema`, `.write.mcp`, `.large.mcp`, `.slice`, `.startup.api` (a refused document PATCH adopts nothing, Git Issue #71); `phonics.usages.api`; `apps.reference-kinds.api`, `library.projection.service` and `apps.reference-port.service` (syllable and sentence references, Git Issue #114) |
| R-25 | `apps.content-versions.api` (public read, CORS header, `CONTENT_NOT_RESOLVED`), `apps.content-versions.service`, `apps.compile.service`; `apps.drafts.service` (a draft is never served, Git Issue #120) |
| R-26 | §19 `requirements.api` (every route through HTTP), `requirements.lists`, `requirements.package`, `requirements.repository` (the store, on the mock and on Postgres); `content-items.package.service`; `requirements.write.mcp` (save, activate, dry-run and import through MCP, Git Issue #113) |
| R-27 | §19 `requirements.api` (check and dry run through HTTP), `requirements.check`, `requirements.lists`, `requirements.mcp`, `requirements.gaps.service` |
| R-28 | §20 `language-assets.*` (referenced syllables and sentences in the set, Git Issue #114); `revisions.service`, `v2-publish.generate`, `file-bytes.service` |
| R-29 | §21 `language-apps.api`, `.assemble`, `.live-version`, `.load`, `.mcp` |
| R-30 | §21 `language-apps.api`, `.overrides.*`, `.repository`, `.write.mcp` |
| R-31 | §22 `v2-format.*`; §23 `v2-publish.*`; `content-store.service` |
| R-32 | §24 `revisions.api`, `.service`, `.snapshot`, `.start`, `.access.api`; `v2-publish.*`. The purge against a real Cloudflare zone: not automated (Git Issues #48, #49) |
| R-33 | `revisions.preview.api`, `revisions.diff` |
| R-34 | `revisions.history.api`, `revisions.rollback.api`, `revisions.access.api`, `revisions.repository`, `revisions.service` (a rollback that cannot be recorded, and its advice to roll back again, Git Issue #71); §47 `audit-log.publish.api` (each rollback is logged) |
| R-35 | `content-items.uploads.api` (an upload is `development`), `content-items.repository`; `access.api` (promote and demote are gone) |
| R-36 | Removed: `access.api`, `old-model.db` |
| R-37 | Removed: `access.api`, `old-model.db` |
| R-38 | §27 `mcp.*`; every `*.mcp.feature` in the feature folders; `mcp.contract` against `docs/mcp-tools.md` (76 tools, 73 with the review flow off; the admin tools in `apps.admin.mcp` and `requirements.write.mcp`); snapshot author only for an editor's `edit` token in `library.snapshots.mcp` |
| R-39 | §28 `mcp-oauth.*`; `mcp-tokens.delegated`. Against a real Claude client: manual (section 40) |
| R-40 | §29 `developer-spec.*` (the parent app contract's samples in `developer-spec.samples`); `container.service` (spec in the image, broken spec stops start-up) |
| R-41 | `error-handling`, `contract.feature`, `mcp.errors.service`, `library.unicode.api`; 400 scenarios in every API feature; U+0000 refused (Git Issue #149): `nul.service`, `nul.api`, `mcp.wiring.mcp`, `mcp-oauth.api` |
| R-42 | Partly: per-feature scenarios that check who and when fields (uploads, snapshots, overrides, activations, revisions, requirements versions, user removal); the audit log in §47 (R-54); every REST write and MCP write tool recorded or listed with its reason, `audit-log.changes.api` and `audit-log.coverage` in §47 and the every-write-tool scenario of `mcp.authorization.mcp` (§27) (Git Issue #118). The `*_by` fields' move to user ids is not built |
| R-43 | Not automated |
| R-44 | §34 migrations, rollback, scripts, client, start-up (with the manifests change-over, `startup.db`); §46 `game-manifests.adopt.service`; `repositories.*`, `data-source.service`; `apps.mirror.api`, `apps.startup.api`, `languages.defaults.db` |
| R-45 | §30 health; §31 CORS, the `Origin` check (`origin.api`), security headers, logging (database errors without values: `logging.service`, `logging.db`, Git Issue #149), rate limits; §32 config; §35 container, shutdown, CI scripts, workflows; CI jobs (section 5). The deploy itself: cl-cms-infra-tofu, not this repo |
| R-46 | Not applicable to the API: web repo (`cl-cms-react-app`) TESTSPEC |
| R-47 | §13 `library.uitexts.api` (import, translations, keys, recordings), `.repository`, `.service`, `.mcp`; `rollback.db` (0033); `language-assets.service`, `requirements.*` and `v2-format.drift` keep the game types only |
| R-48 | §13 `library.uitexts.review.api` (draft, approve, out of date, audit), `.service`, `.mcp` (drafts only) |
| R-49 | §13 `library.uitexts.review.api` (the file), `.service` (order, keys that look like numbers) |
| R-50 | §34 `copy-plan`, `copy-bundle`, `copy-export`, `copy-load`, `copy-verify`, `copy-commands` (service), `copy.db`; by hand: §40 trial copy and the prod cutover |
| R-51 | §45 `home.api` (through HTTP, on mocks and on Postgres: access, the seeded summary, after a publish, UI text, a running publish, a retired language), `home.service` (every count, row and table rule with fakes, the preview's error). The Home page itself: web repo |
| R-52 | §46 `game-manifests.repository` (mock and Postgres), `.service`, `.adopt.service`, `.api`, `.mcp`; §11 `languages.api` and `languages.service` (a new language's manifest, a deleted language's manifests); §34 `startup.db`, `rollback.db` (the down of 0036) |
| R-53 | §46 `game-manifests.view.service`, `.service`, `.api`; §21 `language-apps.assemble.service` (`assembleManifestApps`) |
| R-54 | §47 `audit-log.publish.api` (each Publish and rollback leaves one entry, whatever its outcome; a failing audit store changes no answer and the entry reaches the error log), `audit-log.api` (signed-in admins only, a bearer token refused, paging, filters, no write route), `audit-log.service` (three tries, then the error log), `audit-log.repository` (mock and Postgres), `revisions.service` (an unexpected error is logged without its text); `audit-log.states.api` (promote and demote, #122; a bearer token refused on them, #172), `game-manifests.states.service` (§46: the refused token told, an unknown manifest not); `audit-log.changes.api` and `audit-log.coverage` (change entries, #118); `users.service` and `users.repository` (§8: a change of access, #178); `rollback.db` (0038, 0042, 0046) |
| R-56 | §18 `apps.drafts.service` (the rules), `apps.drafts.api` (the routes, session only), `apps.repository` (the drafts table and proposed documents on the mock and on Postgres), `apps.write.mcp` (the tools' writes are drafts); `rollback.db` (0040) |
| R-58 | §13 `library.media-drafts.service` (the rules), `library.media-drafts.repository` (the table on the mock and on Postgres), `library.media-drafts.api` (the routes, session only), `library.audio.mcp` and `library.image.mcp` (the tools' writes are drafts); `rollback.db` (0042) |
| R-59 | §10 `auth.service` (`requireStaff`), `reviewer-access.api` (every route and MCP tool); §8 `users.service`, `users.api` (an admin lets a reviewer in and out), `users.repository`; §9 `mcp-tokens.principal.service`, `mcp-tokens.service`; §7 `session.service`; §48 `review.service`, `review.api` |
| R-60 | §13 `library.audio-versions.service` (the rules), `library.audio-versions.repository` (the table on the mock and on Postgres), `library.audio-versions.api` (the routes, each kind, a snapshot's recordings), `library.repository` (what a letter's audio fingerprint is made of), `library.media-drafts.service` (an accepted recording is a version); `copy-plan.service` (both tables move); `languages.service`, `languages.api` and `language-references.repository` (a language with recordings is not deleted); `copy-export` and `copy-verify` (rows of a deleted language, an earlier recording's missing file); `rollback.db` (0045) |
| R-61 | §13 `library.reviews.service` (the rules), `library.reviews.repository` (the table on the mock and on Postgres), `library.reviews.api` (the routes, the list, the filter, a recording's state), `library.reviews.mcp` (what a token reads and sets); `rollback.db` (0047), `copy-plan.service`, `language-references` |
| R-57 | §13 `library.match.service` (the match by library key), §18 `apps.language-version.service` (the rules), `apps.language-version.api` (the route), `apps.write.mcp` (the tool `app_contents_copy_to_language`) |
| R-62 | Web only: the web repository's TESTSPEC §32 lists its specs; the public read it opens is R-25's |
| R-63 | §49 `recording-worklist.service`, `recording-worklist.api`, `recording-worklist.mcp`; §13 `library.service` (what an opened library lists); §20 `language-assets.service` (a check on an opened library); the page: web repo |
| R-64 | §50 `groups.repository` (mock and Postgres), `.service` (the rules), `.api` (who may, the codes, a Publish unchanged by groups), `.audit.api`, `.manifest-lock.db`; §46 `game-manifests.service` (a listed manifest is not deleted); §11 `languages.write.mcp` (a language's delete by a tool names the groups it left); `copy-plan.service`; `rollback.db` (the down of 0048). The Groups screen: web repo |
| R-65 | §51 `review-assignments.repository` (mock and Postgres), `.service` (the rules), `.api` (who may, the states an answer sets, its audit entry), `.mcp`, `.switch.api` (off until `REVIEWERS_ENABLED`); §7 `session.service`; §27 `mcp.contract`; §31 `contract`; `.lock.db`; §13 `library.reviews.unit.db`; `language-references.repository`, `copy-plan.service`; `rollback.db` (the down of 0049). The two screens: web repo |
| R-66 | §13 `library.provenance.service` (the snapshot and the review states of the assets used), `library.reviews.repository` and `library.audio-versions.repository` (one language's states and versions); §20 `language-assets.service` (which assets each game uses); §24 `revisions.service` (a Publish records, a rollback copies, a failure warns), `revisions.repository` (the newest revision that ships a version), `revisions.provenance.service` (what is null when something was not recorded); §15 `content-items.uploads.api` (checksum and role), `content-items.provenance.api` (the route: an upload, a Publish, a later change of the library, a rollback, who may, unknown ids), `content-items.mcp` (the tool); `rollback.db` (the down of 0050). The version page: web repo |

## 40. Checks done by hand [manual]

Written procedures only; none runs in CI.

| Check | Procedure | Pass when |
|---|---|---|
| Library registry catch-up on the test VM (R-10, R-44) | `docs/deploy.md` "Catch up the language library once" and `env.README.md` "Upgrading an existing database": back up the database, read the marker with `node dist/db.js status`, run `register-library --dry-run --deployment test`, then the real run, in the stack's `migrate` container | exit 0, the `invariant OK` line, the expected counts for `en`; a second run registers 0 |
| Pack backfill on the test VM (R-18) | `README.md` "Backfilling packs (CLT-205)": `backfill-packs --dry-run --deployment test`, read the report, then the real run; locally `npm run db:backfill-packs -- --dry-run` in the gates container | every item `done` or `skipped`, exit 0; a second run all `skipped` |
| Schema rollback on the test VM (R-44) | `docs/migrations.md` "Runbook": choose rollback or fix forward, `status`, `rollback --to <head> --deployment test --dry-run`, then the real run, with the new image | the exit code table in `docs/migrations.md` (0 done; 2 to 6 refusals change nothing) |
| Trial copy into a throwaway database (R-50) | `docs/content-copy.md`: `copy-export` from test, `migrate` a throwaway database with the same image, `copy-load` dry run then `--apply`, `copy-verify` | `verify: ok`; not yet run (Git Issue #84) |
| Prod cutover (R-50) | `docs/prod-cutover-runbook.md`, by a person, once | every step's check; `verify: ok`; a sign-off per language |
| Migrating a Cloud SQL database (parked) (R-44) | `env.README.md` "Migrating a deployed database": impersonated credentials in a separate gcloud config, connector or Auth Proxy, `npm run db:migrate` | migrations applied; seed and reset refused |
| Claude connector (R-39) | `docs/claude-connector.md`: an owner adds the custom connector; a member creates a token, connects and pastes it; revoke and reconnect; troubleshooting table | Claude connects and calls tools within the token's permission; revoking the token cuts access |
| Boot check locally (R-45) | `bash scripts/ci/boot-check.sh` from the repository root after `npm ci` (`BOOT_CHECK_PORT=<port>` when 5719 is taken) | `boot check passed`, exit 0, nothing left listening on the port (the `gates` job runs the same) |
| Workflow lint locally | `docs/deploy.md` "Checking changes locally": `bash -n` on `scripts/ci/*.sh`, `actionlint` in Docker | no findings (CI repeats this in `ci-scripts` and `workflows`) |
| Dependabot action updates | `.github/dependabot.yml`: a person reviews and merges each pull request after CI | the four checks pass |
| Independent review | Constitution, "Development Workflow & Quality Gates": once the branch's commits, living-document updates included, are in, a reviewer separate from the author reviews the branch locally, before it is pushed and its pull request is opened, started by the session that started the work; each finding becomes a task, and the pull request description lists the findings and the commits that fixed them | findings closed as task commits on the same branch |

The post-deploy smoke test and automatic rollback run in cl-cms-infra-tofu (`deploy-vm.sh`, described in
`docs/migrations.md`), not in this repo; they were not checked here.

## 41. Gaps seen in the tests [not automated]

| Gap | Detail |
|---|---|
| No learner data (R-43) | No test asserts that no table, field or upload holds learner data. It rests on review |
| CDN purge (R-32) | The Cloudflare purger is tested against a fake only; never tried on a real zone (no CDN is applied, Git Issue #48) |
| Real external services | Firebase, GCS, Cloud SQL and app schema URLs are all fakes or stubs (section 3); no test calls the real services |
| Preview sandbox (R-20) | Headers and rewritten pages are checked; behaviour in a real browser is not. A draft preview was played once by hand in a headless Chromium browser with a Feed The Monster build (31 December 2026, `specs/057-library-preview/spec.md`): a renamed letter and its new recording played; a phone, Safari and other games were not tried |
| Previous image on the new schema (R-44) | Only the schema mirror and start-up sync scenarios (`apps.mirror.api`, `apps.startup.api`) check it; expand/contract in general rests on review and `docs/migrations.md` |
| Deployed environment | No test runs against the test VM from this repo |
| Load and performance | No load, soak or timing tests; limits (pool size, upsert concurrency, extraction concurrency) are checked functionally |
| Web app (R-46) | Out of this repo |
| Content copy on Postgres (R-50) | `copy.db.feature` (with the end-to-end scenario of Git Issue #105) was written without a local Postgres; it runs in CI's `test-db` job only. The stores there are memory stores described as GCS buckets, so the wiring to real GCS buckets is covered only by the trial copy (§40) |

## 42. Current pass count [auto]

**The old publishing model's routes and rules, removed (Git Issue #45 part 1, branch `45-remove-old-model`), 2026-12-31.** On `93b1bb16`, in the gate container (`node:22-bookworm-slim`, `git` installed) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests; for `*.postgres.ts` and `src/shared/db` also on Postgres), then the full `test:db` once (in band): 182 of 182 suites, 3204 of 3204 tests. The full `test:coverage` is left to CI. New scenarios were seen failing before the change they check; the one on the generated migration was seen failing with a table's definition left out.

**Review assignments and checklists, slice 1 (Git Issue #62, branch `62-review-assignments`), 2026-12-30.** On `4a5ef453`, with `develop` merged (#65's groups in it), in the gate container (`node:22-bookworm-slim`, `git` installed, `node_modules` in a volume) with a throwaway `postgres:16`: typecheck, lint and `specs:check` pass; `test:coverage` (2 workers) 314 of 314 suites, 5871 of 5871 tests (95.83%, 88.65%, 94.37%, 97.39%); `test:db` (in band) 182 of 182 suites, 3205 of 3205 tests (96.96%, 88.24%, 97.14%, 98.56%). The branch adds 74 scenarios and removes none (61 of them were in that run). After the first independent review the full gates were not run again locally: CI runs them on the pull request. On `11d1ed92`, with the review's fixes and `develop` merged (#184), after `npm ci`: typecheck, lint and `specs:check` pass; outside the container 754 of 755 tests in 44 suites (`review-assignments`, `src/shared/http`, `mcp`, the documents and the architecture), the one failure being the scenario named next, which passed when run again alone, outside the container and in it (10 of 10); on `postgres:16` the feature's 42 of 42 (4 suites). After the second review, on `36f89762` with `develop` merged again (#192): typecheck, lint and 785 of 785 tests in 46 suites (the same, with `test/support`) outside the container, and on `postgres:16` 151 of 151 in 7 suites (the feature, `rollback.db` and `scripts.db`). In fast mode, outside the container, before #192, a scenario of `mcp.guard.api.feature` this branch does not touch (a 9 MB body without a token) lost its connection in five runs, and passed the three times it was run again alone; it passed in the full run.

**The one-off test failures stop (Git Issue #192, branch `192-test-reliability`), 2026-12-30.** On `9ead3d2d` (`develop` merged, with the dependency updates of Git Issue #184), after the independent review's fixes, in the gate container (`node:22-bookworm-slim`, `git` installed) with a throwaway `postgres:16`: typecheck, lint, `npm run specs:check` and `npm run build` pass; `test:coverage` (2 workers) 312 of 312 suites, 5816 of 5816 tests (95.8%, 88.59%, 94.32%, 97.37%); `test:db` (in band) 177 of 177 suites, 3163 of 3163 tests (96.93%, 88.25%, 97.19%, 98.54%). Before the review, on a macOS host (Node 26): a run on `7f4d6ae8` failed one test (a 401 to a 9 MB body lost to `ECONNRESET`), and the run on `d3ea9f78`, which fixes it, passed, 5804 of 5804; and by hand, with the throwaway Postgres paused for 27 s, `session.firebase.api` passed (the scenario it hit took 28.7 s). The branch adds 9 scenarios (29 tests, in `npm test` only) and removes none.

**What is to be created on the recording worklist, slice 3 (Git Issue #41, branch `41-worklist-slice3`), 2026-12-30.** On `3d13da25`, in the gate container (`node:22-bookworm-slim`, `git` installed, `node_modules` in a volume) with a throwaway `postgres:16`: typecheck, lint and `specs:check` pass; `test:coverage` (2 workers) 310 of 310 suites, 5799 of 5799 tests (95.8%, 88.61%, 94.32%, 97.38%); `test:db` (in band) 177 of 177 suites, 3165 of 3165 tests (96.93%, 88.25%, 97.19%, 98.54%). The branch adds seven scenarios and one outline of five rows, and removes none. The commit after this run changes documents only.

**Groups in the API, slice 1 (Git Issue #65, branch `65-group-access-slice1`), 2026-12-30.** On `41e9f21a`, with `develop` merged (#178, #40, #182, #41, #183) and after the fixes of both reviews, in the gate container (`node:22-bookworm-slim`, `git` installed, `node_modules` in a volume) with a throwaway `postgres:16`: typecheck, lint and `specs:check` pass; `test:coverage` (2 workers) 310 of 310 suites, 5787 of 5787 tests (95.8%, 88.59%, 94.32%, 97.37%); `test:db` (in band) 177 of 177 suites, 3163 of 3163 tests (96.93%, 88.25%, 97.19%, 98.54%). An earlier full run, on `01042f7b`, had one failure in `test:db`: a stale expectation in this branch's own manifest-lock scenario, corrected in T022. The commit after this run changes documents only.

**A change of a user says which role the admin saw, after the independent review (Git Issue #183, branch `183-expected-role`), 2026-12-30.** In the gate container (`node:22-bookworm-slim`, `git` installed, a fresh `node_modules`) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests), then the full test once on `cfefb422`, after the review's three findings (T005 to T007) and with `develop` merged in: `npm ci`, typecheck and lint pass; `test:coverage` (2 workers) 303 of 303 suites, 5681 of 5681 tests (95.75%, 88.48%, 94.26%, 97.35%); `test:db` (in band) 171 of 171 suites, 3106 of 3106 tests (96.93%, 88.26%, 97.23%, 98.55%); `npm run specs:check` ok. The branch adds one outline of 4 rows, which runs on the mocks and on Postgres, and removes no test. `npm run build` was left to CI.

**The recording worklist, the API (Git Issue #41, branch `41-recording-worklist`), 2026-12-30.** In the gate container (`node:22-bookworm-slim`, `git` installed for the spec-documents tests) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests), then the full gates on `71ddfb97` (both reviews' findings fixed, `develop` at `d528468f` merged in): `npm ci`, typecheck and lint pass; `test:coverage` (2 workers) 306 of 306 suites, 5712 of 5712 tests (95.76%, 88.52%, 94.28%, 97.37%); `test:db` 173 of 173 suites, 3114 of 3114 tests (96.93%, 88.26%, 97.23%, 98.55%); `npm run specs:check` ok (the TESTSPEC fragment is pending, so the counts are left to the stamp). All pass. Earlier runs had failed: the worklist's first API scenario read a game title `db:seed` does not load (T009), and on `fc94541e`, on a machine under heavy load, two scenarios of `apps.api` ran out of the 20 seconds of their set-up in `test:db`; that run was repeated and passed. The branch adds 35 tests to `npm test` and removes none; it has no migration.

**Rolling back to the live revision after a later attempt (Git Issue #182, branch `182-rollback-after-failed-publish`), 2026-12-30.** On `f554791e`, after the review's fixes (T007, T008) and the merge of `develop` (Git Issue #178), in the gate container (`node:22-bookworm-slim`, `git` installed, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at each commit, then the full gates: typecheck and lint pass; `test:coverage` (2 workers) 298 of 298 suites, 5609 of 5609 tests (95.71%, 88.34%, 94.22%, 97.34%); `test:db` (in band) 168 of 168 suites, 3058 of 3058 tests (96.93%, 88.2%, 97.19%, 98.53%). All pass. Before the review, on `074c8c00`, the first complete `test:db` run failed 3 scenarios this branch does not touch (2 in `developer-spec.api.feature`, 1 in `game-manifests.api.feature`) on a busy machine; their messages were not kept, so the cause is not known. They passed in both complete runs since. The commit after `f554791e` changes documents only.

**The full test of Git Issue #40's branch `40-asset-review-status`, 2026-12-30.** Run at `ba8aa422`, after the second review's findings and the merge of `develop` with Git Issue #178, whose migration makes this one `0047_asset-reviews`, in the gate container (`node:22-bookworm-slim`, Linux) with a throwaway `postgres:16`: `npm ci`, then typecheck, lint, `test:coverage` (2 workers; 303 suites, 5668 tests; statements 95.76%, branches 88.49%, functions 94.26%, lines 97.35%) and `test:db` (171 suites, 3101 tests). All pass. The commit after it changes only documents.

**The contract, the README and the db failure lines say what the API does, after the independent review (Git Issue #152, branch `152-contract-readme-errors`), 2026-12-22.** In the gate container (`node:22-bookworm-slim`, `git` installed for the spec-documents tests) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests; for `src/shared/db` also `scripts.db` and `startup.db` on Postgres; the contract test for `docs/openapi.yaml`), then, after the review's findings (T006 to T010, T012 and T013), the full test once on the head that is pushed: `npm ci`, typecheck, lint and build pass; `test:coverage` (2 workers) 278 of 278 suites, 5168 of 5168 tests; `test:db` (in band) 157 of 157 suites, 2860 of 2860 tests; coverage at or above the 80% threshold in both; `npm run specs:check` ok. All pass. The branch adds 15 tests to `npm test` and 14 to `test:db` (the `startup.service` outline's 13 rows, a `cli.service` row, a `languages.tools.service` scenario) and removes none.

**Manifest states, the API (Git Issue #122, branch `122-manifest-states`), 2026-12-21.** In the gate container (`node:22-bookworm-slim`, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint and the touched folders' tests at 2 workers); `test:coverage` is left to CI. `npm run test:db` (in band) on `78d4750` failed 39 tests in `rollback.db` and `scripts.db`, which still named migration 0037 as the head; after the fix (`81d179a`) it passed 152 of 152 suites, 2801 of 2801 tests (96.89%, 87.88%, 97.02%, 98.4%). `npm run specs:check` ok (the TESTSPEC fragment is pending, so the counts are left to the stamp). After merging `develop` (#63's audit log), renumbering the migration to `0039_game-manifest-state` and wiring the audit log, `npm run test:db` (in band) on `86cd3ba` passed 156 of 156 suites, 2835 of 2835 tests (96.9%, 87.88%, 97.04%, 98.41%).

**Input hardening, after the independent review (Git Issue #149, branch `149-input-hardening`), 2026-12-21.** In the gate container (`node:22-bookworm-slim`, `git` installed for the spec-documents tests) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests; the touched Postgres-only files and API scenarios on Postgres), then, after the review's seven findings (T009 to T015), the full test once on the head that is pushed: `npm ci`, typecheck, lint and build pass; `test:coverage` (2 workers) 274 of 274 suites, 5087 of 5087 tests; `test:db` (in band) 155 of 155 suites, 2824 of 2824 tests; coverage at or above the 80% threshold in both; `npm run specs:check` ok. All pass.

**The refused-token audit scenario waits for its entries, after the independent review (Git Issue #160, branch `160-audit-log-test-wait`), 2026-12-21.** In the gate container (`node:22-bookworm-slim`, `git` installed for the spec-documents tests) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, every API scenario on mocks as the shared step file changed, the audit-log scenarios on Postgres), then, after the review's three findings (T003 to T005), the full test once on the head that is pushed: `npm ci`, typecheck, lint and build pass; `test:coverage` (2 workers) 274 of 274 suites, 5087 of 5087 tests; `test:db` (in band) 155 of 155 suites, 2824 of 2824 tests; coverage at or above the 80% threshold in both; `npm run specs:check` ok. All pass.

**Audit log for Publish and rollback (Git Issue #63, branch `63-publish-audit-log`), 2026-12-19.** On `e654c04`, in the gate container (`node:22-bookworm-slim` with `git` installed, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at each commit (typecheck, lint, the touched folders' tests; the `*.db.steps.ts` of the touched database code), then, as a branch with a migration, `test:db` once (in band): 153 of 153 suites, 2806 of 2806 tests (96.9%, 87.87%, 97.04%, 98.41%), 30 more than before the branch (the new feature's API and repository scenarios on Postgres and 0038's rollback). All pass. `test:coverage` and `build` run in CI; the commit after the run changes only the spec documents.

**Spec documents' numbers set at merge, after the review (Git Issue #137, branch `137-spec-numbers-at-merge`), 2026-12-17.** On
`8de98cf`, before merging `develop`, in the gate container (`node:22-bookworm-slim` with `git` installed, `node_modules`
in a volume) with a throwaway `postgres:16`: fast mode at each of the review's commits (T010 to T020), then the full
gates once: typecheck, lint and build pass; `test:coverage` (2 workers) 268 of 268 suites, 5001 of 5001 tests (95.78%,
88.29%, 94.46%, 97.25%); `test:db` (unsharded, in band) 150 of 150 suites, 2776 of 2776 tests (96.89%, 87.87%, 97.02%,
98.4%); `npm run specs:check` ok (the TESTSPEC fragment is pending, so the counts are left to the stamp). All pass. The
earlier run on `f33c3c3`, before the review, also passed (4971 and 2776 tests). The commit after it changes only this
fragment and `tasks.md`.

**One clock read per MCP token (Git Issue #142, branch `142-token-clock-once`), 2026-12-18.** On `f5d208a`, in the
gate container (`node:22-bookworm-slim`, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at each
commit, then the full gates once: typecheck, lint and build pass; `test:coverage` (2 workers) 267 of 267 suites, 4934
of 4934 tests (95.78%, 88.29%, 94.46%, 97.25%); `test:db` 150 of 150 suites, 2776 of 2776 tests (96.89%, 87.87%,
97.02%, 98.4%). All pass. The new scenario failed before the fix (the token ended 1 ms late) and passes after it. After merging `develop`
at `1e64688` (Git Issue #121, pull request 3, which adds and removes no test) the counts are those plus this branch's one
scenario: 4934 and 2776 tests; the merge ran lint, the document tests and the `mcp-tokens` tests, and CI runs the full
gates. The commit after the full gates changes only this document.

**Manifests in the API, pull request 3 (Git Issue #121, branch `121-manifests-docs`, T031 to T036), 2026-12-18.** On
`92b81ae`, in the gate container (`node:22-bookworm-slim`, `node_modules` in a volume) with a throwaway `postgres:16`:
fast mode at each commit (the version scenarios red before their document, then green), then the full gates once,
because three feature files changed: typecheck, lint and build pass; `test:coverage` (2 workers) 267 of 267 suites,
4933 of 4933 tests (95.78%, 88.29%, 94.46%, 97.25%); `test:db` (unsharded, in band) 150 of 150 suites, 2776 of 2776
tests (96.89%, 87.87%, 97.02%, 98.4%). All pass; no test added or removed. The commit after it changes only this
document.

**The review of Manifests in the API pull request 2 (Git Issue #121, T050 to T056), 2026-12-17.** On `bbee0d1`, in the
gate container (`node:22-bookworm-slim`, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at
each commit, then the full gates once: typecheck, lint and build pass; `test:coverage` (2 workers) 267 of 267 suites,
4933 of 4933 tests (95.78%, 88.29%, 94.46%, 97.25%); `test:db` (unsharded, in band) 150 of 150 suites, 2776 of 2776
tests (96.89%, 87.87%, 97.02%, 98.4%). All pass. A first `test:coverage` run timed out one scenario of
`apps.api.feature` (20 s) while other containers loaded the machine; the file passed alone (93 of 93) and the second
full run above passed. The commit after it changes only this document.

**Manifests in the API, pull request 2 (Git Issue #121, branch `121-manifests-publish`), 2026-12-17.** After merging
`develop` at `63df276` (Git Issue #114, pull request #134), on `3a65a58`, in the gate container
(`node:22-bookworm-slim`, Linux, `node_modules` in a volume) with a throwaway `postgres:16`: fast mode at each commit,
then the full gates once: `npm ci`, typecheck, lint and build pass; `test:coverage` (2 workers) 267 of 267 suites,
4930 of 4930 tests (95.78%, 88.3%, 94.47%, 97.25%); `test:db` (unsharded, in band) 149 of 149 suites, 2771 of 2771
tests (96.93%, 87.82%, 97.08%, 98.42%). All pass. The commit after it changes only this document. An earlier full run
on the branch (before the merges) found one failure the fast mode had missed: the old-model rebuild outline in
`publishing.api.feature` deleted a version the French language manifest pins; its row now deletes an unpinned one
(T025 follow-up).

The merge of `develop` at `7eda2ae` (Git Issue #136, workflow rules, pull request #138; documents only) into
`114-reference-kinds`, on 2026-12-17, ran typecheck, lint and the tests that read the documents (`env-docs`,
`developer-spec.service`, `architecture`) in the gate container; CI runs the full gates again. The full test below stands.

The full test of Git Issue #114's branch `114-reference-kinds` after merging `develop` at `a779eb5` (Git Issue #131,
Postgres tests in four shards, pull request #135) on the merge `ebdf628`, on 2026-12-17, in the gate container
(`node:22-bookworm-slim`, Linux, `node_modules` in a named volume) with a throwaway `postgres:16` (data on a `tmpfs`):
`npm ci`, then typecheck, lint, `test:coverage` (2 workers), build and `test:db` (one unsharded run, threshold on).
All pass. The next commit changes only this document. Each side's tests add up: 4874 + 17 and 2747 + 0 (#131 adds no
`test:db` suite).

| Measure | `npm run test:coverage` | `npm run test:db` |
|---|---|---|
| Test suites | 267 passed, 267 total | 148 passed, 148 total |
| Tests | 4891 passed, 4891 total | 2747 passed, 2747 total |
| Coverage (statements, branches, functions, lines) | 95.78%, 88.3%, 94.34%, 97.26% | 96.93%, 87.82%, 97.07%, 98.42% |

Before that, the full test of Git Issue #114's branch `114-reference-kinds` after merging `develop` at `2517861` (Git Issue #121
part 1, pull request #130) on the merge `692e2af`, on 2026-12-17, in the gate container (`node:22-bookworm-slim`,
Linux, `node_modules` in a named volume) with a throwaway `postgres:16` (data on a `tmpfs`): `npm ci`, then typecheck,
lint, `test:coverage` (2 workers), build and `test:db`. All pass. The next commit changes only this document. Each
side's tests add up: 4832 + 42 and 2724 + 23.

| Measure | `npm run test:coverage` | `npm run test:db` |
|---|---|---|
| Test suites | 266 passed, 266 total | 148 passed, 148 total |
| Tests | 4874 passed, 4874 total | 2747 passed, 2747 total |
| Coverage (statements, branches, functions, lines) | 95.78%, 88.3%, 94.34%, 97.26% | 96.93%, 87.82%, 97.07%, 98.42% |

Before the merge, the full test of Git Issue #114's branch `114-reference-kinds` with the fixes of the review of pull request #134 (on
`develop` at `0a5a16f`, which had not moved) on `fca6a71`, the head after its last code and DEVSPEC change, on
2026-12-17, in the gate container (`node:22-bookworm-slim`, Linux, `node_modules` in a named volume) with a throwaway
`postgres:16`: `npm ci`, then typecheck, lint, `test:coverage` (2 workers), build and `test:db`. All pass. The commits
before it ran typecheck, lint and the tests of what each touched (fast mode); the TESTSPEC commit after it changes only
this document. The review added 2 scenario lines (14 tests across both runs: 8 in `npm test`, 6 in `test:db`) and
removed none.

| Measure | `npm run test:coverage` | `npm run test:db` |
|---|---|---|
| Test suites | 260 passed, 260 total | 145 passed, 145 total |
| Tests | 4777 passed, 4777 total | 2702 passed, 2702 total |
| Coverage (statements, branches, functions, lines) | 95.71%, 88.16%, 94.19%, 97.17% | 96.92%, 87.71%, 96.98%, 98.42% |

Before the review, the full test of Git Issue #114's branch `114-reference-kinds` (syllable and sentence references, on `develop` at
`0a5a16f`, which had not moved) on `b46da61`, the head after its last code and DEVSPEC change, with this document's
counts already edited, on 2026-12-17, in the gate container (`node:22-bookworm-slim`, Linux, `node_modules` in a
temporary volume) with a throwaway `postgres:16` (data on a `tmpfs`): `npm ci`, then typecheck, lint, `test:coverage`
(2 workers), build and `test:db`. All pass. The commits before it ran typecheck, lint and the tests of what each
touched (fast mode). 21 scenarios added, none removed.

| Measure | `npm run test:coverage` | `npm run test:db` |
|---|---|---|
| Test suites | 259 passed, 259 total | 145 passed, 145 total |
| Tests | 4769 passed, 4769 total | 2696 passed, 2696 total |
| Coverage (statements, branches, functions, lines) | 95.71%, 88.16%, 94.19%, 97.17% | 96.92%, 87.71%, 96.98%, 98.42% |

**The four `test-db` shards, proved locally (Git Issue #131, 2026-12-17).** On `131-shard-test-db` at `a089336` (T002; T008
later changed only which reports the merge counts), in the gate container with a new throwaway `postgres:16` for each shard, `npm run test:db -- --shard="$SHARD/4"
--coverageThreshold="{}"` passed every shard: 36 suites and 528 tests, 36 and 865, 36 and 727, 35 and 559 (143
suites and 2679 tests in all, the count of one unsharded run on `develop`), each exiting 0 although alone it is
below 80% (shard 1: 51.57% of branches). They took 118, 202, 210 and 171 s on this machine (Apple silicon, one at a
time), which says nothing about GitHub's runners. `npm run test:db:merge-coverage` on the four reports with `4`
printed 96.92%, 87.71%, 96.98%, 98.42% (statements, branches, functions, lines) and exited 0; on shards 1 and 3
with `2` it printed 81%, 68.35%, 79.17%, 84.54%, named branches and functions and exited 1; with `4` it refused the
folder ("expected 4 coverage reports, found 2") and exited 1. A second merge of one folder first counted the
merged report as a shard; fixed (T008). On GitHub the shards' times and the pull request's wait (expected about 8
minutes, section 5) are to be measured on the first CI run.

The full gates of `131-shard-test-db` after the fixes of the independent review of pull request #135 (T009 to T013;
`develop` had not moved from `2517861`), on `5b1f860`, on 2026-12-17, the same way: `npm ci`, typecheck, lint,
`test:coverage` (2 workers: 263 of 263 suites, 4849 of 4849 tests; 95.82%, 88.28%, 94.41%, 97.29%), build and
`test:db` (one unsharded run, threshold on: 146 of 146 suites, 2724 of 2724 tests; 96.93%, 87.82%, 97.07%, 98.42%).
All pass. The commits before it ran the fast-mode gates; the TESTSPEC commit after it changes only this document.

The full gates of `131-shard-test-db` after merging `develop` at `2517861` (pull request #130, Git Issue #121 part 1), on
2026-12-17, on the merged tree, in the gate container with a throwaway `postgres:16`: `npm ci`, typecheck, lint,
`test:coverage` (2 workers: 263 of 263 suites, 4842 of 4842 tests; 95.82%, 88.28%, 94.41%, 97.29%), build and
`test:db` (one unsharded run, threshold on: 146 of 146 suites, 2724 of 2724 tests; 96.93%, 87.82%, 97.07%, 98.42%).
All pass.

The full gates of `131-shard-test-db` on `7d7c3ff` (T006; `develop` had not moved from `0a5a16f`), on 2026-12-17,
in the gate container with a throwaway `postgres:16`: `npm ci`, typecheck, lint, `test:coverage` (2 workers: 257 of
257 suites, 4745 of 4745 tests; 95.76%, 88.14%, 94.25%, 97.21%), build and `test:db` (one unsharded run, threshold
on: 143 of 143 suites, 2679 of 2679 tests; 96.92%, 87.71%, 96.98%, 98.42%, the merged figures of the four shards).
All pass. The commits before it ran the fast-mode gates; the TESTSPEC commit after it changes only this document.

The full test of Git Issue #113's branch `113-mcp-admin-tools` (the MCP admin tools, with `develop` at `a9701c5`
merged in, and the fixes of the review of pull request #129) on `16912cd`, the head after its last code and DEVSPEC
change, on 2026-12-17, in the gate container (`node:22-bookworm-slim`, Linux, `node_modules` in a temporary volume)
with a throwaway `postgres:16`: `npm ci`, then typecheck, lint, `test:coverage` (2 workers), build and `test:db`. All
pass. The commits before it ran typecheck, lint and the tests of what each touched (fast mode); the TESTSPEC commit
after it changes only this document.

| Measure | `npm run test:coverage` | `npm run test:db` |
|---|---|---|
| Test suites | 256 passed, 256 total | 143 passed, 143 total |
| Tests | 4735 passed, 4735 total | 2679 passed, 2679 total |
| Coverage (statements, branches, functions, lines) | 95.76%, 88.14%, 94.25%, 97.21% | 96.95%, 87.71%, 97.12%, 98.42% |

Before the review, the same branch passed the same full gates on `7d5d086` on 2026-12-16 with 4729 and 2673 tests and
coverage 95.76%, 88.13%, 94.25%, 97.21% (`test:coverage`) and 96.92%, 87.71%, 96.98%, 98.42% (`test:db`).

Before that, Git Issue #110's branch `110-error-codes` (the error codes in the contract, with the independent review's
fixes and `develop` merged in) passed the same full gates on its final head on 2026-12-16 with 252 and 140 suites,
4654 and 2618 tests, and coverage 95.69%, 88.03%, 94.15%, 97.16% (`test:coverage`) and 96.92%, 87.71%, 96.98%, 98.42%
(`test:db`).

Before that, Git Issue #71's branch, merged with `develop` a second time, passed the same full gates on 2026-12-16
with 4644 and 2618 tests and the same coverage, and after its first merge, on 2026-12-15, with 4617 and 2594 tests. #71's commits T001 to T003 passed the full gates on their own trees with only the 36 `test:db`
failures `develop` had then (fixed by pull request #101); T004 to T006 passed typecheck, lint, `test:coverage`, build
and the Postgres files of the features each touched; T007 and T008 change only documents.

The content copy review nits (Git Issue #105, pull request #108, branch `105-content-copy-nits`) after merging
`develop` at `33899d2`: CI on `08ea16b` on 2026-12-15, `gates` (`test:coverage`: 251 of 251 suites, 4601 of 4601
tests; 95.68%, 87.97%, 94.11%, 97.16%) and `test-db` (140 of 140 suites, 2592 of 2592 tests; 97.03%, 87.89%,
97.08%, 98.4%). All pass. The review of #108 added commits after that head; a commit cannot hold CI's result on
itself, so their run is on the pull request. Locally (macOS, no Docker) every commit passed typecheck, lint and
`test:coverage` with two workers, apart from tests that fail under load and pass alone; `test:db` ran in CI only.

The Home page summary (Git Issue #111, branch `111-home-summary`) after the merge of `develop` (Git Issue #110) and the
review of pull request #126, on 2026-12-16, at `2cdf4f9` (T014 changes only this document), in the gate container
(`node:22-bookworm-slim`, Linux) with a throwaway `postgres:16`: fast mode at each commit, then the full gates once:
typecheck and lint pass; `test:coverage` (2 workers) 254 of 254 suites, 4678 of 4678 tests (95.72%, 88.07%, 94.21%,
97.18%); `test:db` 141 of 141 suites, 2628 of 2628 tests (96.92%, 87.71%, 96.98%, 98.42%). All pass.

A rollback that cannot be recorded (Git Issue #71, `specs/075-rollback-not-recorded`, branch `71-rollback-message`)
on 2026-12-16, at `0c08094` (T003 changes only this document), in the gate container (`node:22-bookworm-slim`,
Linux) with a throwaway `postgres:16`: fast mode at each commit, then the full gates once: typecheck and lint pass;
`test:coverage` (2 workers) 254 of 254 suites, 4678 of 4678 tests (95.72%, 88.08%, 94.21%, 97.18%); `test:db` 141 of
141 suites, 2628 of 2628 tests (96.92%, 87.71%, 96.98%, 98.42%). All pass. The scenario counts are unchanged: the
rollback scenario was rewritten, not added.

The users list with deactivated users (Git Issue #117, branch `117-users-status`) on 2026-12-16, at `fe94e5c` (T005
changes only this document), in the gate container (`node:22-bookworm-slim`, Linux) with a throwaway `postgres:16`
(its data directory on a `tmpfs`, `fsync=off`: the Docker disk of the machine filled up on the first try, which failed
the run, not a test): fast mode at each commit, then the full gates once: typecheck and lint pass; `test:coverage`
(2 workers) 254 of 254 suites, 4687 of 4687 tests (95.72%, 88.08%, 94.21%, 97.18%); build passes; `test:db` 141 of 141
suites, 2633 of 2633 tests (96.92%, 87.71%, 96.98%, 98.42%). All pass. After the review of pull request #128, at
`f95cd79` (T009 changes only this document), the same way: fast mode at each commit, then the full gates once:
typecheck and lint pass; `test:coverage` (2 workers) 254 of 254 suites, 4688 of 4688 tests (95.72%, 88.08%, 94.21%,
97.18%); build passes; `test:db` 141 of 141 suites, 2633 of 2633 tests (96.92%, 87.71%, 96.98%, 98.42%). All pass.
After the merge of `develop` (Git Issue #71, pull request #127), at `9ed69e4` (the next commit changes only this
document), the same way: the full gates once: typecheck and lint pass; `test:coverage` (2 workers) 254 of 254 suites,
4688 of 4688 tests (95.72%, 88.09%, 94.21%, 97.18%); build passes; `test:db` 141 of 141 suites, 2633 of 2633 tests
(96.92%, 87.71%, 96.98%, 98.42%). All pass.

Manifests in the API, pull request 1 (Git Issue #121, branch `121-manifests-api`), after merging `develop` at
`0a5a16f` (#129), on 2026-12-17, in the gate container (`node:22-bookworm-slim`, Linux, `node_modules` in a temporary
volume) with a throwaway `postgres:16`: fast mode at each commit, then the full gates once on the merge (`88d6b21`; T017 changes only this document): `npm ci`,
typecheck and lint pass; `test:coverage` (2 workers) 262 of 262 suites, 4822 of 4822 tests (95.81%, 88.26%, 94.4%, 97.29%); build passes; `test:db` 146 of 146 suites, 2722 of 2722 tests (96.96%, 87.82%, 97.07%, 98.46%). All pass.
After the fixes of the independent review of pull request #130 (T037 to T045; `develop` had not moved), the same way
on `b0f1951` (the next commit changes only this document): typecheck and lint pass; `test:coverage` (2 workers) 262
of 262 suites, 4832 of 4832 tests (95.82%, 88.24%, 94.38%, 97.29%); build passes; `test:db` 146 of 146 suites, 2724 of 2724 tests (96.93%, 87.82%, 97.07%, 98.42%). All pass.
CI is the one full test run (Git Issue #143, documents only), the last branch under the earlier rules: fast mode at
each commit (lint and the `env-docs`, `developer-spec.service` and `architecture` tests: 3 of 3 suites, 51 of 51
tests), then the full gates once on `6915e41` (the next commit changes only this document) in the gate container
(`node:22-bookworm-slim`, arm64, `node_modules` in a volume) with a throwaway `postgres:16`: typecheck and lint pass;
`test:coverage` (2 workers) 267 of 267 suites, 4933 of 4933 tests (95.78%, 88.29%, 94.46%, 97.25%); `test:db` 150 of
150 suites, 2776 of 2776 tests (96.89%, 87.87%, 97.02%, 98.4%). All pass.

Coverage threshold: 80% global, all four metrics, in both `test:coverage` and `test:db` (section 6).

## 43. What counts as passing [auto]

**Before every commit**, **fast mode**, the default (`CLAUDE.md`, constitution Principle VIII and "Living Specs (SDAD)
and Spec Kit"): `npm run typecheck`, `npm run lint` and the tests for the files the commit touches, each run as its own
step and all green, and the body carries the line `Gates (fast mode): <what was run>`. The tests for the files it
touches are the tests of each touched file's own folder: `npx jest <folder>` for every `src/features/<name>` touched
(its `__tests__`), and for a file under `src/shared/<area>`, `scripts/` or `test/`, that area's own tests.
`--findRelatedTests` is not used: every API steps file imports the whole app, so it would run the full suite (4933
tests for one service file); effects across features are CI's to catch. A change to a `*.postgres.ts` file or under `src/shared/db/`
also runs its `*.db.steps.ts` files with `npm run test:db -- <paths> --coverageThreshold='{}'` (a subset cannot meet
the global threshold, so it is turned off for that run only). A commit that changes only
documents runs lint and the tests that read those documents (`env-docs`, `developer-spec.service`, `architecture`); one
that changes `docs/openapi.yaml` also runs the contract test (`src/shared/http/__tests__/contract.steps.ts`).

**The full gates** are:

1. `npm run typecheck`
2. `npm run lint`
3. `npm run test:coverage`, with the 80% threshold met
4. `npm run build`
5. `npm run test:db`, with its 80% threshold met

CI on the pull request is a branch's one full run (below); no full local run comes before the push (Git Issue #143).
A red check is fixed on the branch, one commit per failure, and pushed again; when the same check is still red after
two fix pushes, or the failure is flaky or in the infrastructure, the agent stops and tells the person. They run locally only: once before the
push of a branch that changes anything under `drizzle/` or any `*.schema.ts` (`npm run test:db`); in the release check (one full run of
`develop`, below); and at every commit in **full local mode**, when a person asks for it (for example when CI is down).

A change that needs no feature folder (typos, dependency bumps, configuration, documentation only) follows the same
rules (fast mode; documents only as above).

New scenarios are written first and seen to fail (red) before the code that makes them pass; they are committed with
that code, never failing on their own. A change that removes code removes that code's tests in the same commit; its
pull request says how many tests it added and removed, and this document's counts are updated to match (section 1's
and the section tables' by `npm run specs:stamp` in the branch's stamp commit, Git Issue #137). No
`--no-verify`, squashing or rebasing.

**Before a merge to `main` or `develop`**: the four CI checks pass on the pull request (by rule; GitHub does not
enforce it, section 5): `gates` (the spec-documents check, lint, typecheck,
`test:coverage`, `npm run build`, image build), `test-db` (green only when its four shards passed and their
merged coverage meets the threshold; Git Issue #131), `ci-scripts`, `workflows`. The constitution (Principle VI)
also requires that `npm run build` succeeds and the built server boots and serves `/health`; the `gates` job checks
both with `scripts/ci/boot-check.sh` (section 5). A failing test, type error, lint error or build error blocks the merge.
A branch is reviewed by a reviewer separate from its author before it is pushed and its pull request into `develop` is
opened (section 40), and a person reviews every pull request before it merges (constitution, "Development Workflow &
Quality Gates"). The release pull request from `develop` into `main`, opened only when a person asks for it (meant once
each working day), gets a light final review and its check step: CI on the release pull request; one full local run
of `develop` in Docker (`test:coverage`, `build`, then `test:db`), started when it opens; and, when the release carries a
migration, the up → down → up round trip (in that `test:db` run) and the previous image's tests on the new schema
(`env.README.md`, "Local Postgres"). The session that opened the release pull request runs the full local run and the
migration checks and writes the three results in its description; it merges only when a person says so.

Skipped or focused tests (`.skip`, `.only`) and placeholder scenarios are blockers; none exist after the merge of
`develop` (`6af7a60`) into `issue-72`.

## 45. Home page summary (R-51) · 24 scenarios [auto]

Git Issue #111, `specs/111-home-summary`. Placed after section 44's number because sections are never renumbered;
the change log stays last.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/home/__tests__/home.api.feature` | 10 | test, db | R-51 (R-02 every role, R-41 401) |
| `src/features/home/__tests__/home.service.feature` | 14 | test | R-51 |

Checks: 401 signed out; a contributor and an `upload` token read it; the seeded counts, the readiness table's order
and an English row; after a publish, the live revision with its publisher's email, the language's apps published
and its short check; a new English UI text string missing in every other language; a running publish; a retired
language counted and left out of the table; a new language in setup; one language whose library listing, or whose
library summary, fails on purpose (still 200, the row's `failed`). The service scenarios cover each count, the three
attention rows, the publish card with and without a live revision, a preview that answers a client error
(`pendingError`), a 5xx `AppError` and an unexpected error (both fail the summary), one language at a time, one
language's summary or checks failing, and no languages. An API scenario with no languages at all is not possible:
the harness seeds the fixtures, whose languages hold content and cannot be deleted. Tests added by #111: 24 scenarios
(24 Jest tests), 7 of them after the review of pull request #126; none removed.

## 46. Manifests (R-52, R-53, R-55) · 131 scenarios [auto]

Git Issue #121, `specs/121-manifests-api` (pull request 1: manifests exist and change; Publish does not read them
yet). Placed after section 45 because sections are never renumbered; the change log stays last.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/game-manifests/__tests__/game-manifests.repository.feature` | 16 | test, db | R-52, R-53 |
| `src/features/game-manifests/__tests__/game-manifests.view.service.feature` | 6 | test | R-53 |
| `src/features/game-manifests/__tests__/game-manifests.service.feature` | 27 (2 outlines) | test | R-52, R-53, R-64 |
| `src/features/game-manifests/__tests__/game-manifests.adopt.service.feature` | 17 | test | R-44, R-52 |
| `src/features/game-manifests/__tests__/game-manifests.api.feature` | 17 (2 outlines) | test, db | R-02, R-41, R-52, R-53 |
| `src/features/game-manifests/__tests__/game-manifests.mcp.feature` | 5 | test, db | R-38, R-52 |
| `src/features/game-manifests/__tests__/game-manifests.pin-lock.db.feature` | 4 | db | R-19, R-52 |
| `src/features/game-manifests/__tests__/game-manifests.qa.service.feature` | 6 (1 outline) | test | R-55 |
| `src/features/game-manifests/__tests__/game-manifests.state.db.feature` | 1 | db | R-44, R-55 |
| `src/features/game-manifests/__tests__/game-manifests.states.service.feature` | 24 (5 outlines) | test | R-28, R-52, R-55 |
| `src/features/game-manifests/__tests__/game-manifests.states.api.feature` | 8 (2 outlines) | test, db | R-05, R-32, R-55 |

The review of pull request 2 (T050, T052) adds `pin-lock.db` (Postgres only, through the repositories as the app wires
them): a pin written while a delete holds its version waits and is refused `UNKNOWN_VERSION`; a delete while a pin is
not yet committed waits and keeps the version; a pin of a version already deleted is refused; a write keeping a pin
whose version is gone is not. Each scenario holds the other side's transaction open by hand, so it gives the same
answer on every run, and the first and third fail on every run without the pin writes' lock (3 of 3 runs, checked by
removing the wiring). It also adds one scenario each to §15's `content-items.repository` (`deleteUnpinned`, mock and
Postgres), `content-items.delete.service` (a pin after the service's check still refuses the delete) and
`content-items.cleanup.service` (a version pinned after the scan stays and is not reported). 7 added, none rewritten
or removed.

Pull request 2 (`121-manifests-publish`) changes the counts to repository 15 (a start-up step recorded once), service
25 (a missing language manifest made when read), adopt 15 (the one-time refresh of untouched language manifests, four
scenarios; Publish from fresh manifests writes the same bytes as from the app lists, over the fixtures and 300 seeded
random sets) and the new `expand.db` (after Apps tab edits the previous image's automatic list equals the language
manifest; it fails without the order write; Git Issue #124 removed it with the dual write it checked). Elsewhere it adds: §15 content items (pinned versions refused before the
live check, `force` included; clean-up keeps them; `pinnedBy` over REST and MCP), §19 (`requirements_list_missing`'s
app entry from the manifest), §20 (the asset set follows the manifest), §21 language apps (the list is the manifest,
the Apps tab and the tools write it, reset keeps the place, removed and back on, a lost manifest recovered), §24
revisions (a newer unpinned upload does not ship, moving the pin does, off games and empty languages, a missing pinned
version, a study manifest not published, revisions record their manifests, the rollback warning in the service, over
HTTP and in `revisions_get_status`), §34 (the copy moves the manifests; 0037's rollback with a recorded step). In all
39 scenarios added, 13 rewritten (they now move a pin first or expect the pinned version), none removed.

Manifest states (Git Issue #122, `specs/122-manifest-states`) adds four files. `qa.service`: the QA location's files
(a manifest as a v2 language file at its version, the index of the manifests in QA, no-cache, a refused root, a
bucket error is 503). `state.db` (Postgres only): a row inserted without a state, as the previous image does, is
Production, and an unknown state is refused by the check. `states.service`: promote (file, then state, then index;
the event with the actor's user id and the outcome), the cross-check gate (`blocking` and `check-failed` refuse, a game that is off is not checked, a check
that cannot run refuses), nothing to promote, wrong state, a stale version, a QA write failure that changes nothing,
an index failure that is logged, refusals and failures told to the port (an unexpected error's text never), move back
(the file removed after the commit, a removal failure logged), every write of a manifest in QA refused (nine writes and the Apps tab),
writes in Development and Production keep the state, and `markPublished` (QA to Production with its file removed; a
manifest moved back, or changed and promoted again, while the Publish ran keeps its state; deleted manifests passed
over). `states.api` keeps only the wiring (each rule once, at the lowest layer): the hard requirement (promoting writes
only under `static/qa/`, never `static/v2/`; a language manifest in Development is never in the live files after
Publish; one in QA published becomes Production, its QA file gone), move back, the gate over HTTP (the library
connection), bearer tokens and contributors refused, and bad requests. Elsewhere one scenario each in §46's
repository (the state column), service (a new manifest in Development), adopt (two: the change-over makes
Production; after it, a missing language manifest starts in Development), api (the state filter and field) and mcp (the state on the
read tools); §23's generator (the rule by state, outline of three, and a language left out); §24's preview (the drop
reason) and service (`onPublished`: reported after a recorded publish, a failure logged, nothing on a rollback or
without manifests: three); §34's `rollback.db` (an untouched 0039 rolls back without the flag, a manifest out of
Production needs it); §47's `audit-log.states.api` (four: a promote, a move back and a refused promote recorded,
and a Publish of a promoted language manifest recorded once, as the Publish). 52 scenarios added; 42 rewritten (§29's two developer-spec scenarios read the contract's version
1.3; §34's `rollback.db` (36) and `scripts.db` (4) read the new head, 0039); none removed.
Refused tokens (Git Issue #172): `game-manifests.states.service` adds three (one an outline of two: told as refused on
promote and on move back; an unknown manifest not told; one that cannot be read leaves a warning); none removed.

Checks: the repository contract on the mock and on Postgres (one language manifest per language, list order, locked
writes, deletes by language, a game listed twice refused on insert and write); the view (pinned and newest versions, newer available, a pinned version gone, the
games available to add, the counts); the service (create, rename, describe, delete with the version check and its
refusals; add, remove, on and off, retitle, reorder, move a pin, each with its refusals; the language manifest of a
new language; the asset checks, a failing check shown as `check-failed`, every game checked in one call (one library
read per manifest read), a call that fails marking each game `check-failed`, checks limited to the first games); the
start-up change-over (today's order, titles, on and off and pins, an empty manifest, a second start making nothing
and reading the language manifests in one query, a language manifest another instance made meanwhile kept, two
starts at once making one per language, a pack not ready and a missing part kept with their problems, the log line,
a failure stopping the start); over HTTP on mocks and Postgres (every language
has its manifest after the start-up, which publishes nothing; reads, filters, 400, 404, 401; the writes and their
codes; 403 for contributors and upload tokens; an editor's `edit` token allowed on every write, today's rule;
`include=checks`); the two MCP read tools (caps, people by id and role,
`NOT_FOUND`, `VALIDATION`). Elsewhere: `languages.api` and `languages.service` (§11), `language-apps.assemble.service`
(§21, four scenarios for `assembleManifestApps`), `language-assets.service` (§20, three for `checkMany`: one library
open for several apps, none for no apps, other errors thrown), `startup.db` and `rollback.db` (§34). Tests added by
#121: 84 scenarios (73 here, 11 in other sections), 10 of them by the review of pull request #130; none removed. Checked by hand later: SC-007 (speed on a copy of real data,
before `develop` goes into `main`).

## 47. Audit log (R-54) · 69 scenarios [auto]

Git Issue #63, `specs/063-publish-audit-log`. Placed after section 46 because sections are never renumbered; the
change log stays last.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/audit-log/__tests__/audit-log.repository.feature` | 10 | test, db | R-54 |
| `src/features/audit-log/__tests__/audit-log.service.feature` | 11 (1 outline) | test | R-54 |
| `src/features/audit-log/__tests__/audit-log.api.feature` | 17 (4 outlines) | test, db | R-02, R-41, R-54 |
| `src/features/audit-log/__tests__/audit-log.publish.api.feature` | 11 | test, db | R-05, R-34, R-54 |
| `src/features/audit-log/__tests__/audit-log.states.api.feature` | 6 | test, db | R-54, R-55 |
| `src/features/audit-log/__tests__/audit-log.changes.api.feature` | 11 (1 outline) | test, db | R-42, R-54 (every REST change is an entry; Git Issue #118) |
| `src/features/audit-log/__tests__/audit-log.coverage.feature` | 3 | test | R-42, R-54 (every documented write and write tool recorded or listed; Git Issue #118) |

Checks: the repository contract on the mock and on Postgres (an entry reads back whole; newest first, ties the
later-stored first; paging; kind and time-range filters with `from` inclusive and `to` exclusive; a repeated id keeps
the first entry); the service (a new id; a store failing once is retried and keeps one entry; a store failing three
times leaves the whole entry in the error log and recording still resolves; the public shape); over HTTP on mocks and
Postgres (an admin reads, pages and filters; malformed queries 400; editors and contributors 403, a bearer token of an admin 403 (session only), signed out 401;
`POST`, `PUT`, `PATCH` and `DELETE` 404 and the log unchanged); and the publish hook: a publish that works (its
languages and its language manifest), one refused for a missing file (its revision and reason), one refused while
another runs (no revision), a write failing part-way (the languages it was sending), a rollback that works (each of
three actions one entry), a rollback to the live revision and to an unknown one (failed), the audit store refusing
every write (the publish still answers 201 and the error log holds the entry), a bearer token refused on publish and on rollback
(`refused`, the token's owner, no token text in the log; the API writes both entries in the background, so the scenario reads the log again until they are there, Git Issue #160), a bearer token refused while the audit store never answers (both 403 at once, without waiting for the entry), and requests refused by a role or a body (no entry). Elsewhere: in `revisions.service.feature` (§24) one step (an unexpected error's entry is
`INTERNAL_ERROR` without the error's text), the entry's check in the not-recorded, recovered and taken-over scenarios,
and one scenario (a rollback to a revision that did not publish is logged as failed) and one scenario in `rollback.db.feature` (§34: a stored entry makes the
rollback of 0038 need the flag). The promote and move back wiring (Git Issue #122, `audit-log.states.api`): a
promote (who, the language, the manifest and its version), a move back (`demote`) and a promote refused by the
cross-check (`refused`, `CROSS_CHECK_FAILED`) each leave one entry, and a Publish of a promoted language manifest
leaves one publish and one promote entry, nothing for its move to Production (the scenarios read one kind at a time,
as the Background's manifest writes are `change` entries). A bearer token refused on promote and on move back (Git Issue
#172) leaves one `refused` entry each (the token's owner, the manifest, no token text; written in the background, so the
scenario reads the log until they are there), and gets its 403 at once while the audit store never answers. Tests added by #63: the scenarios of the four files here, one in `revisions.service.feature` (§24) and one in `rollback.db.feature` (§34); none removed.

Change entries (Git Issue #118, `specs/118-audit-log-every-change`): the repository reads a `change` entry back whole
and filters by record; the service stores a change with the same tries and error-log fallback, lists entries with
`change` (null for the other kinds), and records an MCP write via `mcp` unless the tool is check-only or touched
nothing; over HTTP an admin narrows the log to one record and to `kind=change`, and an empty `record` is 400.
`audit-log.changes.api` drives probe routes behind the real guards: a 200, a 204 with every path parameter as a
record, a 201 naming the `Location` id, a session-only mount, and a bearer token (`via: bearer`, its owner, no token
text) are recorded; a read, a 400, a 500, an unmatched route, a public mount, a signed-out request and a listed check
(`POST /api/ui-texts/import/preview`) are not. `audit-log.coverage` fails when a documented write on a mount that records
nothing is not in `NOT_RECORDED`, or a listed operation or tool does not exist or gives no reason. Elsewhere:
`mcp.authorization.mcp.feature` (§27) checks that each write tool's sample call leaves one entry naming it and its
owner, none for the check-only tools; `mcp.errors.service.feature` (§27) two scenarios of the registry's `onWrite`
(told of a successful write with its ids, before the answer; not told of errors, refusals, invalid input or reads);
`rollback.db.feature` (§34) one scenario (a change entry makes the rollback of 0042 need the flag). After review: a path
mounted twice and a real `PUT /api/languages/{code}/apps/order` (three mounts) are one entry each; a store that never
answers gives up after 2 s a try and the entry reaches the error log; a person created, changed and removed through
`/api/users` is named by user id, the path as the contract writes it, and no other email is in the log; a bearer
change and an MCP write name the token's id (and the repository reads a bearer change back whole); a `Location` that
cannot be decoded is recorded without that id; a handler that answers and then throws, while a slow store holds the
answer, sends its answer once and leaves one entry. After the merge-up with #55: `apps.language-version.api` checks that a
call with a missing reference and a dry run leave no entry and a stored draft one entry naming the source document, the
new document and its draft; `apps.write.mcp` checks the same for `app_contents_copy_to_language` (a new dry-run
scenario); `audit-log.coverage` checks the lists of writes recorded only when they store something; the every-write-tool
scenario expects no entry for that tool's dry-run sample. Tests added by #118: the two files above (13 scenarios), one
scenario in `apps.write.mcp`, 2
scenarios in `audit-log.repository`, 5 in `audit-log.service`, 3 in `audit-log.api` (and one more row of its
malformed-query outline), 2 in `mcp.errors.service`, 1 in `rollback.db`, and one step in the every-write-tool
scenario; none removed.

Who and which kind of record (Git Issue #171, `specs/171-audit-log-screen`): the repository contract narrows by person,
together with a kind, and by kind of record (changes through REST and MCP, and the kinds of entry that belong to one),
and by both on a page of one with the total of every match, the same on the mock and on Postgres; over HTTP one read of
each, an empty `actor` and an unknown `recordType` 400, and `recordType` on the entry; the service's public shape holds
it. `audit-log.coverage` fails when a recorded write or write tool has no kind of record, or a mount or tool prefix
belongs to two, whichever is listed first. The error line of a lost entry keeps its scenarios (`audit-log.service`,
`audit-log.publish.api`): `docs/deploy.md` now points operators at it.

A change of access (Git Issue #178, `specs/178-audit-user-changes`): the repository contract reads both sides back, also
without a "before" and without an "after" (mock and Postgres); the service lists it and puts it in the error line of a lost entry; over HTTP
a reviewer added, made staff, given another note and removed leave four entries, all but the note's with the access they
had and have (none before the add, none after the removal), and no note or email of theirs in the log; a change to a
person whose row cannot be read again still names them. A change of languages alone keeps the role on both sides, and an add
after a removal has nothing before, over HTTP too. `audit-log.coverage` also fails when a kind of
entry belongs to two kinds of record.

## 48. Reviewer reads (R-59) · 16 scenarios [auto]

Git Issue #61, `specs/061-reviewer-roles`.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/review/__tests__/review.api.feature` | 7 (1 outline) | test, db | R-59 |
| `src/features/review/__tests__/review.service.feature` | 9 (1 outline) | test | R-59 |

Checks: only the reviewer's own languages, the same refusal for a language the CMS has and one it has not, a language
taken away refused at the next request, what an asset and a game carry (and that usages and staff emails are left out),
the games of the live revision only (an edit since the Publish is not seen, nor a manifest only in QA; a rollback shows the
restored titles; nothing live, or a language retired since, is an empty list; a game with a part that no longer exists is
left out; a stored file that cannot be read is an error), and the wiring over the seeded library and games.

## 49. Recording worklist (R-63) · 34 scenarios [auto]

Git Issue #41, `specs/173-recording-worklist` and `specs/191-worklist-placeholders`.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/recording-worklist/__tests__/recording-worklist.api.feature` | 8 (1 outline) | test, db | R-63 |
| `src/features/recording-worklist/__tests__/recording-worklist.mcp.feature` | 5 | test, db | R-63, R-38 |
| `src/features/recording-worklist/__tests__/recording-worklist.service.feature` | 21 (2 outlines) | test | R-63 |

Checks: the order (equal texts by id), who needs an item (a phoneme's need falls on its letters; another failed rule is no
need, nor a rule already met or a text too long; two failed rules of one game count once), which games count, a check that cannot run, the filters, paging and whole-list counts, one library read; what is to be created: the rule's words, one line for the same need, a text too long for the rule, no line where a new item cannot help, the filters but not the page (service, with fakes); the
route over the seeded library and games, an editor's upload that takes a letter or a word off the list and a token's draft that
does not, a created word that takes one off what is to be created and is listed, 400 naming the parameter, 401 and 404 (API); the tool answers what the route answers, with what is to be created for a game switched on, in any case of the code,
at most 100 items a page (MCP). What an opened library lists, with the recordings (not
pictures) waiting for review, and that it works a list out once are in `library.service` (§13), a check on a library its caller opened in `language-assets.service` (§20), and the refusal of
reviewers in `reviewer-access.api` (§10).

## 50. Groups (R-64) · 46 scenarios [auto]

Git Issue #65, `specs/065-group-access`, slice 1.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/groups/__tests__/groups.repository.feature` | 10 | test, db | R-64 |
| `src/features/groups/__tests__/groups.service.feature` | 17 (2 outlines) | test | R-64 |
| `src/features/groups/__tests__/groups.api.feature` | 11 (3 outlines) | test, db | R-02, R-05, R-32, R-52, R-64 |
| `src/features/groups/__tests__/groups.audit.api.feature` | 4 | test, db | R-54, R-64 |
| `src/features/groups/__tests__/groups.manifest-lock.db.feature` | 4 | db | R-52, R-64 |

Checks: the repository contract on the mock and on Postgres (list order, a code used once, open or closed, one manifest
per language, a write that fails or changes nothing, a deleted language leaving every group); the rules with fakes
(codes, versions, what a closed group refuses, a language manifest refused, what a group shows of a manifest); over HTTP
who may read and who may change (contributors and every token refused), the error codes, a listed manifest that cannot be
deleted until it is taken away, a deleted language, and that a Publish with groups writes the same files as one without;
the audit entries of each change and none for a change that changes nothing; on Postgres a give and a delete of the same
manifest waiting for each other. Elsewhere: `game-manifests.service` (§46, the refused delete), `copy-plan.service`,
`rollback.db` and `scripts.db` (§34). The Groups screen: web repo.

## 51. Review assignments (R-65) · 86 scenarios [auto]

Git Issue #62, `specs/062-review-assignments` and `specs/197-review-assignments-slice2`.

| File | Scenarios | Runs in | R-ids |
|---|---|---|---|
| `src/features/review-assignments/__tests__/review-assignments.repository.feature` | 13 | test, db | R-65 |
| `src/features/review-assignments/__tests__/review-assignments.service.feature` | 39 (7 outlines) | test | R-61, R-65 |
| `src/features/review-assignments/__tests__/review-assignments.api.feature` | 19 (1 outline) | test, db | R-02, R-05, R-54, R-61, R-65 |
| `src/features/review-assignments/__tests__/review-assignments.switch.api.feature` | 5 (2 outlines) | test, db | R-02, R-65 |
| `src/features/review-assignments/__tests__/review-assignments.mcp.feature` | 5 (3 outlines) | test, db | R-05, R-38, R-65 |
| `src/features/review-assignments/__tests__/review-assignments.lock.db.feature` | 5 | db | R-61, R-65 |

Checks: the repository contract on the mock and on Postgres (the checks in their order, progress, who may still answer,
an answer that is undone with its unit, one that was stored since its check was read, a done assignment that is not cancelled, a language that is gone); the rules with fakes (what a range, a state and a
checklist leave in, what cannot be assigned or changed, the state at a day in UTC, the list's order, names for editors
only, the three verdicts and their comments, an item answered in part, a done assignment that is to be cancelled (and a due date that passed, which is refused first), an answer about content that changed, a cancel or a new reviewer while an
answer is on its way, the same answer twice, twice at once and from the next reviewer, a skip that names a recording); over HTTP who may read, assign, change and answer
(contributors, tokens), who may filter by which reviewer, what a range selects against the library's own list (from a later
place, by review state, those that changed since their review, words with and without a recording), what an item says changed until it is answered again, an answer that shows as
the asset's and the recording's review state in the library, and its audit entry found by the assignment, the asset and
the recording version; the three tools; with `REVIEWERS_ENABLED` off (`review-assignments.switch.api`, and one outline of
the MCP file) a 404 on every route for an admin, an editor, a contributor, a token and nobody, no tools, and the review
states still working; on Postgres an answer against a cancel (and a cancel against the last answer), against its own copy and against a new reviewer, and a new
assignment against the delete of its language, each waiting for the other. Elsewhere: `library.reviews.unit.db` (§13, a
review stored in another write's unit), `language-references.repository` (§33), `copy-plan.service`, `rollback.db` and
`scripts.db` (§34), `session.service` (§7, who gets `canUseReviewAssignments`), `contract` (§31) and `mcp.contract` (§27)
in both states. The test app has the setting on, the server's default is off. The two screens: web repo.

## 44. Change log

- 2026-12-07 — george dzavashvili — First draft, describing the code on `main` at `934e6fe`.
- 2026-12-09 — george dzavashvili — Section 43: the constitution's commit gates now match `CLAUDE.md`, and fast mode is described as the one exception.
- 2026-12-10 — Bernhard Cena — UI text (Git Issue #43): the five `library.uitexts.*` feature files, the 0033 rollback scenario, the MCP contract's 54 tools, R-47 to R-49 and the rows of R-05, R-09, R-13, R-14, R-15 and R-38; the summary counts and the pass count of the T004 gates at `5242b53`.
- 2026-12-10 — Bernhard Cena — QA fixes for UI text (T008): `library.uitexts.api` has 19 scenarios and `.review.api` 10; the summary counts.
- 2026-12-11 — George Dzavashvili — Tokens can't change app-facing content without Publish (Git Issue #83): token-refusal scenarios for rebuild requests, version delete, superseded removal and preview creation; section 15 counts 241 scenarios; the R-05 row names them.
- 2026-12-11 — George Dzavashvili — MCP publish status (issue #85): `revisions.mcp.feature` (6 scenarios) in section 24, the MCP contract's 55 tools.
- 2026-12-11 — George Dzavashvili — Git Issue #74: the `gates` job's boot check (sections 5 and 43), `boot-check.service.feature` (9 scenarios) and the fifth `workflows.service.feature` scenario in section 35, and the boot check run by hand in section 40.
- 2026-12-11 — George Dzavashvili — Section 29: `developer-spec.samples.feature` (the parent app contract's sample files checked against a real publish of the fixtures) and the third document in the other developer spec files (30 scenarios); the R-40 row; the summary's file and scenario counts at `abfd816` (GitHub issue #87).
- 2026-12-11 — George Dzavashvili — Security and consistency fixes (Git Issue #68): `origin.api.feature` (section 31, R-45) and the `languages`, `engines` and `apps` `.order.service.feature` files (sections 11, 14, 18), with their counts.
- 2026-12-11 — George Dzavashvili — MCP publish status QA (issue #85): `revisions.tools.service.feature` (6 scenarios) in section 24 (142).
- 2026-12-11 — George Dzavashvili — Content copy (Git Issue #84): the seven `copy` feature files in section 34 (230
  scenarios), R-50 in section 39, the trial copy and the cutover in section 40, a gap in section 41.
- 2026-12-11 — George Dzavashvili — Section 29: the QA hardening of `developer-spec.samples.feature` (8 scenarios: an update run is refused under CI and always fails); the summary's scenario count at `5e0b675` (GitHub issue #87).
- 2026-12-11 — George Dzavashvili — Session and token expiry (Git Issue #70): session expiry and renewal scenarios (section 7, 93 scenarios), token expiry and unique-hash scenarios (section 9, 38), the snapshot author by token permission (section 13, 355); the R-01, R-04 and R-38 rows name them.
- 2026-12-11 — George Dzavashvili — MCP game gaps (issue #86): `requirements.mcp.feature` (18 scenarios) and `requirements.gaps.service.feature` (4) in section 19 (62), the MCP contract's 56 tools.
- 2026-12-11 — George Dzavashvili — Merge of `develop` (`439ef44`) into the parent app contract branch (#97): section 1's counts describe the merged tree (256 feature files, 2791 scenario lines of which 401 outlines, 281 step files: 243 in `npm test`, 131 in `npm run test:db`), counted as the earlier rows were.
- 2026-12-11 — George Dzavashvili — Merge of `develop` (`f516544`) into the content copy branch (#95): section 1's counts describe the merged tree with the seven `copy` feature files (263 feature files, 2842 scenario lines of which 408 outlines, 288 step files: 249 in `npm test`, 138 in `npm run test:db`); section 35 keeps develop's 58.
- 2026-12-11 — Bernhard Cena — Requirements rules (Git Issue #72): `requirements.api.feature` and `requirements.repository.feature` (sections 2 and 19), R-26's and R-27's rows, the two requirements gaps removed (section 41); the summary counts and the pass count of the T005 gates at `5f73f9e`; after the QA review (T010), R-44 off `requirements.repository.feature`'s row and section 42's note on T010's 30 example rows.
- 2026-12-14 — Bernhard Cena — Merge of `develop` (`6af7a60`) into the requirements rules branch (Git Issue #72): section 1's counts describe the merged tree (265 feature files, 2863 scenario lines of which 423 outlines, 291 step files: 251 in `npm test`, 140 in `npm run test:db`), counted as the earlier rows were; section 19 lists develop's `requirements.gaps.service.feature` and `requirements.mcp.feature` (18) beside ours (83) and R-27's row names `requirements.gaps.service`; sections 42 and 43 describe the gates on the merged tree; section 42 records develop's own 36 failing Postgres tests (`rollback.db`, `scripts.db`), which fail the same on develop alone.
- 2026-12-14 — George Dzavashvili — Git Issue #38: sections 5 and 43 say pull requests into `develop` run the same four CI checks, required on `main` only, and section 35 counts the new `workflows.service.feature` scenario that checks the `ci.yml` triggers (6 in the file, 59 in the section).
- 2026-12-14 — George Dzavashvili — Git Issue #38 (review of #101): sections 5 and 43 no longer say the checks are required on `main` only; they must be green before a merge into `main` or `develop`, and GitHub enforces this on neither branch today.
- 2026-12-14 — George Dzavashvili — Git Issues #70 and #84 (review of #101): section 34 counts `rollback.db.feature`'s two new scenarios for the down of `0034_session-token-expiry` (42 in the file, 232 in the section) and says why seeded rollbacks past 0034 clear the seed's token ends.
- 2026-12-14 — George Dzavashvili — Git Issue #38 (review of #101): section 1's scenario lines are 2866 (2863 at the `6af7a60` merge plus this pull request's three new scenarios), counted as the earlier rows were; 265 feature files and 423 outlines are unchanged.
- 2026-12-14 — George Dzavashvili — Git Issues #70 and #84 (review of #101): section 42 records that the 36 failing `test:db` tests are fixed; CI's `test-db` on #101 passed 2515 of 2515.
- 2026-12-14 — George Dzavashvili — Review fixes for the work merged on 11 December: R-01 to R-50 in the introduction; recounted, with the document's own method, `origin.api` (9; section 31), `session.api` (24; section 7 now 94), `copy-commands.service` (8; section 34 now 234), `boot-check.service` (11; section 35 now 61), `revisions.mcp` (8) and `revisions.tools.service` (7; section 24 now 145), `requirements.mcp` (19; section 19 now 84) and `developer-spec.samples` (9; section 29 now 32); section 1 counts 2878 scenario lines of which 424 outlines; the R-38 row names the snapshot author rule for an editor's `edit` token.
- 2026-12-14 — George Dzavashvili — Git Issue #38 (workflow rules): section 43 gives fast mode's full gate at the end of the branch, the gate for a documents-only commit and the tests it runs, the person's review before a merge, the tests removed with removed code and the reviews before `develop` and `main`; section 40's QA pass is now the independent review of every pull request into `develop`.
- 2026-12-14 — George Dzavashvili — Content copy review fixes (Git Issue #105): section 34 counts `copy-bundle.service` 10, `copy-export.service` 14, `copy-load.service` 23 (2 outlines), `copy-plan.service` 9, `copy-verify.service` 8 and `copy.db` 8 (section now 261) and describes what they add; section 1 counts 2905 scenario lines of which 425 outlines; the section 41 gap says the end-to-end Postgres scenario runs in CI only and real GCS only in the trial copy.
- 2026-12-14 — George Dzavashvili — Content copy, review of pull request #106 (Git Issue #105): section 34 counts `copy-commands.service` 10, `copy-export.service` 17, `copy-load.service` 31 (2 outlines), `copy-plan.service` 10 and `copy-verify.service` 11 (section now 278) and says what they add; section 1 counts 2922 scenario lines of which 425 outlines.
- 2026-12-14 — Bernhard Cena — Small API inconsistencies (Git Issue #73): the 33 renamed feature files (28
  `.service`, 4 `.repository`, `health.api`) in sections 2, 4 and their tables; the new scenarios for the schema
  fetch time (section 18, 369), the slug cut (section 13, 356) and rolling back `0035` (section 34, 231); section
  1's counts (2869 scenario lines); section 42's gates at `9adfeed`. After the QA review (T009): the start-up sync's
  two fetch-time scenarios (section 18, 371; section 1, 2871 scenario lines).
- 2026-12-15 — Bernhard Cena — Merge of `develop` (`7579bca`) into the API inconsistencies branch (Git Issue
  #73): section 1 counts the merged tree; develop's new counts kept under the renamed names
  (`requirements.mcp` 19, `revisions.tools.service` 7); section 34 adds the `0035` scenario to develop's (235;
  `rollback.db` 43); section 42 the full run on the merged tree.
- 2026-12-15 — Bernhard Cena — Merge of `develop` (`6dace15`, the content copy fixes) into the API
  inconsistencies branch (Git Issue #73): section 1 counts the merged tree (2930 scenario lines, 425
  outlines); section 34 adds the `0035` scenario to develop's (279); section 42 says what ran after this merge.
- 2026-12-15 — George Dzavashvili — Content copy review nits after pull request #106 (Git Issue #105, `specs/106-content-copy-nits`): section 34 counts `copy-commands.service` 11, `copy-export.service` 19, `copy-load.service` 35 (2 outlines) and `copy-verify.service` 12 (section now 286) and says what they and `copy.db` add; section 1 counts 2930 scenario lines of which 425 outlines; the trace targets cite PRD v0.13 and DEVSPEC v0.16.
- 2026-12-15 — George Dzavashvili — Merge of `develop` (`33899d2`, the API inconsistencies of Git Issue #73) into the content copy review nits branch (Git Issue #105): both sides' changes kept, #73's renamed feature files and the review nits' copy counts; v0.19, one above both sides' v0.18; the trace targets cite PRD v0.14 and DEVSPEC v0.17.
- 2026-12-15 — George Dzavashvili — The pass count after merging `develop` (`33899d2`) into the content copy review nits branch (Git Issue #105): recounted on the merged tree with the document's own method, section 1 counts 2938 scenario lines of which 425 outlines (265 feature files) and section 34 counts 287 (develop's 279 plus the review nits' eight).
- 2026-12-15 — George Dzavashvili — Content copy, review of pull request #108 (Git Issue #105): section 34 counts `copy-export.service` 21, `copy-load.service` 37 (3 outlines) and `copy-verify.service` 13 (section now 292) and says what they add; section 1 counts 2943 scenario lines of which 426 outlines, recounted from the tree; section 42 adds CI's run on `08ea16b` (`test-db` 140 of 140 suites, 2592 of 2592 tests); the trace targets cite DEVSPEC v0.18.
- 2026-12-15 — George Dzavashvili — Content copy, second review of pull request #108 (Git Issue #105): section 34 counts `copy-load.service` 39 (3 outlines) and `copy-verify.service` 14 (section now 295) and says what they add; section 1 counts 2946 scenario lines of which 426 outlines, recounted from the tree; the trace targets cite DEVSPEC v0.19.
- 2026-12-15 — George Dzavashvili — Content copy, third review of pull request #108 (Git Issue #105): section 34 counts `copy-commands.service` 13 (4 outlines) (section now 297) and says what it, `copy-load` and `env.service` add; section 1 counts 2948 scenario lines of which 427 outlines, recounted from the tree; the trace targets cite DEVSPEC v0.20.
- 2026-12-15 — Bernhard Cena — Writes that finish or fail cleanly (Git Issue #71): the new scenarios in
  `users.service.feature` (section 8, 54), `languages.service.feature` and `languages.api.feature` (section 11, 113),
  `content-items.delete.service.feature` (section 15, 242), `apps.repository.feature`, `apps.startup.api.feature` and
  the new `apps.update.service.feature` (section 18, 373), `revisions.service.feature` (section 24, 146); the R-22, R-24
  and R-34 rows; section 1's counts at `issue-71` after T006 (266 feature files, 2882 scenario lines of which 425
  outlines, 292 step files: 252 in `npm test`, 140 in `npm run test:db`), counted as the earlier rows were. Section 42
  is updated after the issue's one full run.
- 2026-12-15 — Bernhard Cena — Merge of `develop` (`33899d2`, with Git Issue #73) into the half-done writes
  branch (Git Issue #71): section 1 counts the merged tree (266 feature files, 2949 scenario lines of
  which 427 outlines, 292 step files: 252 in `npm test`, 140 in `npm run test:db`); sections 18
  (379) and 24 (149) add #71's scenarios to develop's, under develop's file names; section 42 the full run on
  the merged tree.
- 2026-12-16 — Bernhard Cena — Merge of `develop` (`4f2993d`: the content copy review nits of #108 and the
  licence) into the half-done writes branch (Git Issue #71): section 1 counts the merged tree (266 feature
  files, 2967 scenario lines of which 429 outlines, 292 step files: 252 in `npm test`, 140 in
  `npm run test:db`); section 42 keeps both sides' paragraphs and gives the full run on this merge.
- 2026-12-16 — George Dzavashvili — MCP tool count (Git Issue #113): the R-38 row counts 56 tools in `docs/mcp-tools.md`, as the app registers, instead of 54; v0.24 after merging `develop` (v0.23, Git Issue #71), and the trace targets cite PRD v0.15 and DEVSPEC v0.22.
- 2026-12-16 — Bernhard Cena — Error codes in the contract (Git Issue #110): `contract.feature` 11 (section 31): two
  scenarios check the `Error` schema's code enum against the codes the API sends, both ways, in place of the
  revisions-only one; section 1 counts 2968 scenario lines of which 429 outlines (266 feature files, 292 step files:
  252 in `npm test`, 140 in `npm run test:db`); the trace targets cite DEVSPEC v0.22.
- 2026-12-16 — Bernhard Cena — Error codes in the contract, after the independent review and the full run (Git Issue
  #110): section 31 counts `contract.feature` 12 (2 outlines), with the outline on how the search finds a code;
  section 1 counts 2969 scenario lines of which 430 outlines (266 feature files, 292 step files); section 42 gives the
  full gates; the trace targets cite PRD v0.15.
- 2026-12-16 — Bernhard Cena — Merge of `develop` (`f0b09a8`, the MCP tool count of Git Issue #113) into the error
  codes branch (Git Issue #110): both sides' changes kept (the R-38 row's 56 tools; sections 1, 31 and 42 of #110);
  v0.25, one above both sides' v0.24; the trace targets cite PRD v0.16 and DEVSPEC v0.23. `develop` changed no feature
  file, so section 1's counts stand.
- 2026-12-16 — Bernhard Cena — Error codes in the contract (Git Issue #110): section 42 gives the full test of the
  branch's final head, the head that holds it, with the counts only; no earlier run stands for that head.
- 2026-12-16 — George Dzavashvili — Home page summary (Git Issue #111, `specs/111-home-summary`): new section 45 for the `home` scenarios (17), the R-51 coverage row, the counts in sections 1 and 42, and `home` among the features with no repository in section 2.
- 2026-12-16 — George Dzavashvili — Merge of `develop` (Git Issue #110, error codes in the contract) into the Home page summary branch (Git Issue #111): both sides' changes kept (sections 31 and 42 of #110; section 45 and the R-51 row of #111); section 1 counts 268 feature files and 2986 scenario lines of which 430 outlines; v0.26, one above both sides' v0.25; the trace targets cite PRD v0.17 and DEVSPEC v0.24.
- 2026-12-16 — George Dzavashvili — Review of the Home page summary (pull request #126, Git Issue #111): section 45 counts 24 scenarios (`home.api` 10, `home.service` 14: one language at a time, a language that cannot be read, a 5xx preview error, a draft language, no languages in full); section 1 counts 2993 scenario lines; section 42 gives the full gates after the review.
- 2026-12-16 — George Dzavashvili — A rollback that cannot be recorded (Git Issue #71, `specs/075-rollback-not-recorded`, from the review of #109): section 24 says how the rollback scenario checks its advice to roll back again, the R-34 row in section 39 names it, and section 42 gives the full gates; no count changes.
- 2026-12-16 — George Dzavashvili — Users list with deactivated users (Git Issue #117, `specs/117-users-status`): section 8 counts 64 scenarios (`users.api` 31, `users.service` 14: the `status` filter, each user's status and removal time, and after the review of #128 a second removal and `findAll` keeping a deactivated row); section 1 counts 3003 scenario lines; section 42 gives the branch's full gates.
- 2026-12-16 — George Dzavashvili — Merge of `develop` (Git Issue #71, a rollback that cannot be recorded, pull request #127) into the deactivated users branch (Git Issue #117): both sides' changes kept (sections 24, 39 and 42 of #71; sections 8 and 42 of #117); section 1 recounted on the merged tree, unchanged at 268 feature files and 3003 scenario lines of which 430 outlines (#71 rewrote a scenario, adding none); section 42 gives the merge's full gates; v0.28, one above both sides' v0.27; the trace targets cite PRD v0.18 and DEVSPEC v0.26.
- 2026-12-16 — George Dzavashvili — MCP admin tools (Git Issue #113, `specs/113-mcp-admin-tools`): sections 18 and 19 add `apps.admin.mcp` (25) and `requirements.write.mcp` (11), section 27 recounts `mcp.authorization.mcp` (7) and `mcp.errors.service` (32) and checks the `admin` level and 67 tools, the R-04, R-22, R-23, R-26 and R-38 rows name them, section 1 is recounted, and section 42 gives the full gates of `7d5d086`; trace targets PRD v0.19 and DEVSPEC v0.27.
- 2026-12-17 — George Dzavashvili — Review of pull request #129 (Git Issue #113): sections 18, 19 and 27 recount `apps.admin.mcp` (27), `requirements.write.mcp` (13) and `mcp.http.api` (20) for the activation annotations, the fitted `NOT_FOUND` next steps and a deactivated admin's token, the R-04 row and the section 27 note name the last, section 1 is recounted (3047 scenario lines, 433 outlines), and section 42 gives the full gates of `16912cd`.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 1 (Git Issue #121, `specs/121-manifests-api`): new section 46 (66 scenarios in six files) and R-52 and R-53 in section 39; sections 11 (115), 21 (96) and 34 (299) count the scenarios added there; section 1 counts 276 feature files, 3121 scenario lines (437 outlines) and 303 step files; sections 27 and 39 count 69 tools; section 42 gives the full gates after merging `develop` (#129); v0.30, one above `develop`'s v0.29.
- 2026-12-17 — George Dzavashvili — Review of pull request #130 (Git Issue #121): section 46 counts 73 scenarios (repository 14, service 24, adopt 9, api 16) and says what the review's scenarios check (one library read per manifest read, duplicate games refused, the start-up's one query, the `language-taken` skip, two starts at once, an editor's `edit` token on the writes); section 20 counts 29 (`language-assets.service` 21, `checkMany`); section 1 counts 3131 scenario lines; section 42 gives the full gates after the fixes; still v0.30.
- 2026-12-17 — George Dzavashvili — Postgres tests in four shards (Git Issue #131, `specs/131-shard-test-db`): sections 1, 4, 5 and 6 describe `test-db-shard` (four Jest shards, each with its own Postgres, threshold off) and `test-db` (merges their coverage with `npm run test:db:merge-coverage` and applies the 80% threshold), with the expected wait of about 8 minutes as an estimate to be measured on the first CI run; section 35 counts `coverage-merge.service.feature` (7) and `workflows.service.feature` (8) (section now 70); section 1 counts 271 feature files and 3056 scenario lines; section 42 records the four shards and the merge run locally; section 43 says what `test-db` requires; trace target DEVSPEC v0.30.
- 2026-12-17 — George Dzavashvili — Postgres tests in four shards (Git Issue #131): section 42 records the branch's full gates on `7d7c3ff` (4745 and 2679 tests; the unsharded `test:db` coverage equals the four shards' merged coverage).
- 2026-12-17 — George Dzavashvili — Merge of `develop` (Git Issue #121, manifests in the API part 1, pull request #130) into the Postgres shards branch (Git Issue #131): both sides' changes kept (section 46, R-52, R-53 and the counts of #121; sections 4, 5, 6, 35, 42 and 43 of #131); section 1 recounted on the merged tree (277 feature files, 3140 scenario lines of which 438 outlines, 304 step files: 263 in `npm test`, 146 in `npm run test:db`); section 42 gives the merge's full gates (4842 and 2724 tests); v0.32, above `develop`'s v0.30; the trace targets cite PRD v0.20 and DEVSPEC v0.30.
- 2026-12-17 — George Dzavashvili — Review of pull request #135 (Git Issue #131): section 5's `test-db` always runs and the shards keep their reports 3 days; section 35 counts `coverage-merge.service.feature` (11: the entry run through tsx, a file one shard never loaded; section now 74); section 1 counts 3144 scenario lines of which 439 outlines; the introduction names section 4; the trace targets cite PRD v0.20 and DEVSPEC v0.30; still v0.32, which follows v0.30 because v0.31 is pull request #134's.
- 2026-12-17 — George Dzavashvili — Review of pull request #135 (Git Issue #131): section 42 records the full gates after the fixes, on `5b1f860` (4849 and 2724 tests).
- 2026-12-17 — George Dzavashvili — Syllable and sentence references (Git Issue #114, `specs/114-reference-kinds`): sections 13, 18 and 20 add `library.projection.service` (6), `library.public-audio.api` (6) and `apps.reference-kinds.api` (5) and recount `apps.compile.service` (14), `apps.definition.service` (20), `apps.mcp` (22) and `language-assets.api` (9); section 1 counts 273 feature files and 3068 scenario lines; section 39 names the new files under R-11, R-12, R-24 and R-28; section 42 gives the branch's full gates; v0.31 (v0.30 is taken by the work of #121).
- 2026-12-17 — George Dzavashvili — Review of pull request #134 (Git Issue #114): section 18 adds `apps.reference-port.service` (2) and counts 416 scenarios, section 33's `reference-guard.repository` covers syllables and sentences (5 scenario lines, 3 outlines), section 1 counts 274 feature files, 3070 scenario lines and 300 step files, section 39 names both under R-12 and R-24, and section 42 gives the full gates after the fixes; stays v0.31.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`2517861`, Git Issue #121 part 1, pull request #130) into the syllable and sentence references branch (Git Issue #114): both sides' changes kept (sections 11, 20, 21, 27, 34, 39, 42 and 46 of #121; sections 13, 18, 20, 33, 39 and 42 of #114); section 20 counts 30 (`language-assets.api` 9, `language-assets.service` 21); section 1 recounted on the merged tree: 280 feature files, 3154 scenario lines of which 441 outlines, 307 step files (266 in `npm test`, 148 in `test:db`); stays v0.31, above `develop`'s v0.30; the trace targets cite PRD v0.21 and DEVSPEC v0.29.
- 2026-12-17 — George Dzavashvili — Full gates of the merge of `develop` (`2517861`, Git Issue #121 part 1) into `114-reference-kinds` (Git Issue #114): section 42 gives them for `692e2af` (266 and 148 suites, 4874 and 2747 tests); stays v0.31.
- 2026-12-17 — George Dzavashvili — Workflow rules (Git Issue #136): section 40's independent review happens on the branch before it is pushed and its pull request opened, and section 43 says so, runs fast mode's full gates before the review and again before the push, and calls the pull request from `develop` into `main` a release opened only when a person asks for it, meant once each working day.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (Git Issue #131, Postgres tests in four shards, pull request #135) into the workflow rules branch (Git Issue #136): both sides kept; v0.34 follows v0.32.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`a779eb5`, Git Issue #131, Postgres tests in four shards, pull request #135) into the syllable and sentence references branch (Git Issue #114): both sides' changes kept (sections 1, 4, 5, 6, 35, 42 and 43 of #131; sections 13, 18, 20, 33, 39 and 42 of #114); this branch's changes, written above as v0.31, now land as v0.35, because `develop` moved past them to v0.32 and v0.33 and v0.34 are held by other open work (#121 part 2, #136); section 1 recounted on the merged tree: 281 feature files, 3167 scenario lines of which 443 outlines, 308 step files (267 in `npm test`, 148 in `test:db`); 69 MCP tools and migration head `0036_game-manifests` unchanged (#131 adds neither); section 42 gives the merge's full gates; the trace targets cite PRD v0.21 and DEVSPEC v0.33.
- 2026-12-17 — George Dzavashvili — Full gates of the merge of `develop` (`a779eb5`, Git Issue #131) into `114-reference-kinds` (Git Issue #114): section 42 gives them for `ebdf628` (267 and 148 suites, 4891 and 2747 tests); stays v0.35.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`7eda2ae`, Git Issue #136, workflow rules, pull request #138) into the syllable and sentence references branch (Git Issue #114): both sides kept (#136's sections 40 and 43 as written; sections 1, 13, 18, 20, 33, 39 and 42 of #114); #136 changed documents only, so section 1's counts are unchanged on the merged tree (281 feature files, 3167 scenario lines of which 443 outlines, 308 step files); section 42 records the merge's checks (CI is the full run); stays v0.35, after `develop`'s v0.34.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 2 (Git Issue #121): sections 1, 15, 19, 20, 21, 24, 34 and 46 count the 39 added scenarios (13 rewritten, none removed) and the new `game-manifests.expand.db.feature`; section 42 gives the full gates on `3a65a58` (4930 and 2771 tests); v0.36, above `develop`'s v0.35 after merging `63df276` (#114), replacing the v0.33 this branch first planned.
- 2026-12-17 — George Dzavashvili — Review of Manifests in the API pull request 2 (Git Issue #121, T050 to T057): sections 1, 15, 39 and 46 count the 7 added scenarios (none rewritten or removed) and the new `game-manifests.pin-lock.db.feature`; section 42 gives the full gates on `bbee0d1` (4933 and 2776 tests); still v0.36.
- 2026-12-18 — George Dzavashvili — Manifests in the API, pull request 3 (Git Issue #121): the version scenarios of `developer-spec` move to `game-developer-spec` 2.3 and `parent-app-contract` 1.2 (section 29); no scenario added or removed, counts recounted and unchanged; the full gates on `92b81ae` (section 42); v0.37.
- 2026-12-18 — George Dzavashvili — One clock read per MCP token (Git Issue #142): sections 1 and 9 count the 1 added scenario of `mcp-tokens.service.feature` (none rewritten or removed; 3214 scenario lines); section 42 gives the full gates on `f5d208a` (4934 and 2776 tests); v0.38, after the v0.37 held by open work (#121 documents).
- 2026-12-18 — George Dzavashvili — Merge of `develop` (`1e64688`, Git Issue #121 pull request 3) into the one clock read per MCP token branch (Git Issue #142): both sides kept (#121's sections 29 and 42; sections 1, 9 and 42 of #142); recounted on the merged tree: 283 feature files, 3214 scenario lines of which 443 outlines; #121 added no test, so the totals are develop's plus this branch's one scenario (4934 and 2776 tests); stays v0.38, above `develop`'s v0.37; the trace targets cite PRD v0.23 and DEVSPEC v0.35.
- 2026-12-17 — George Dzavashvili — Section 1's rows `Feature files`, `Scenario lines`, `Step files` and the new `MCP tools`, the section tables' scenario counts and headings, and section 42's entries are written by `npm run specs:stamp` and checked by `npm run specs:check` (Git Issue #137); sections 5 and 43 add the check to `gates` (with `--require-stamped` into `main`), and section 35 adds `spec-docs.service.feature` and the two scenarios added to `workflows.service.feature`.
- 2026-12-17 — George Dzavashvili — Section 42 gives the branch's full gates after its review.
- 2026-12-17 — George Dzavashvili — Section 35 describes the scenarios the second review added: Gherkin synonyms, a singular heading, two rows for one file, a shared base name, and the messages for no repository and a fragment already on `develop`.
- 2026-12-18 — George Dzavashvili — CI is the one full test run (Git Issue #143, `specs/143-ci-one-full-run`): section 43 makes fast mode the default at every commit, CI on the pull request a branch's one full run (a red check fixed one commit per failure), runs `test:db` locally once for a migration branch, names the release check's three results and keeps full local mode for when a person asks; section 40's independent review starts once the branch's task commits are in.
- 2026-12-18 — George Dzavashvili — Full gates of the CI-is-the-one-full-run branch (Git Issue #143, `specs/143-ci-one-full-run` T006): section 42 gives them for `6915e41` (typecheck, lint, `test:coverage` 4933 tests, `test:db` 2776 tests, all pass).
- 2026-12-18 — George Dzavashvili — Review of CI is the one full test run (Git Issue #143, T007 to T018): section 43 defines the tests for the files a commit touches (the tests of each touched file's own folder, never `--findRelatedTests`, and `test:db` on the touched Postgres files with the threshold off), adds `npm run build` to the full gates, makes a change under `drizzle/` or to a `*.schema.ts` the trigger for the local `test:db`, stops for the person when CI stays red after two fix pushes, has the release session write the three results, runs the contract test for an `openapi.yaml` change and says a change with no feature folder follows the same rules; section 40's review starts once the living-document updates are in.
- 2026-12-18 — George Dzavashvili — Merge of `develop` (`f05799b`, Git Issue #137, pull request 146) into the CI-is-the-one-full-run branch (Git Issue #143): both sides kept; this branch started under the old rule, so it adds no fragments, takes v0.40 above develop's stamped v0.39, and keeps every change-log line of both sides.
- 2026-12-18 — George Dzavashvili — Section 2.1 says where a new test belongs: each rule is tested once, at the lowest layer that can prove it (Git Issue #133).
- 2026-12-19 — George Dzavashvili — Audit log for Publish and rollback (Git Issue #63): section 47 added (the audit log's repository, service, read route and publish hook scenarios), R-54's row in the requirement coverage (the read is session only: a token is refused), R-34 and R-42 updated, and the rollback of 0038 in section 34.
- 2026-12-19 — George Dzavashvili — Section 42: the `test:db` run of the audit log branch (Git Issue #63).
- 2026-12-21 — Bernhard Cena — Input hardening (Git Issue #149): `nul.service.feature`, `nul.api.feature` and `logging.db.feature` get rows in section 31, which with sections 27 and 28 describes the new scenarios of `logging.service`, `phonics.api`, `mcp.wiring.mcp` and `mcp-oauth.api` and the picture rows of `media-types.service` and `library.image.mcp`; section 39's R-11, R-41 and R-45 rows name them.
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): `multipart.service.feature` refuses a text field and a file name holding U+0000, and `nul.api.feature` an upload's text field (section 31).
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): `nul.api.feature` refuses U+0000 in a body under `/api/apps`, which pins the check after a mount's own parser (section 31).
- 2026-12-21 — Bernhard Cena — Review of the input hardening (Git Issue #149): `nul.service.feature` shows the URL path refused only for an escaped NUL, `%2500` let through (section 31).
- 2026-12-21 — Bernhard Cena — Section 42: the full test of the input hardening branch, after its review (Git Issue #149).
- 2026-12-21 — Bernhard Cena — The refused-token audit scenario waits for its entries (Git Issue #160): `audit-log.publish.api.feature` reads the log again until the two entries the API writes in the background are there (section 47).
- 2026-12-21 — Bernhard Cena — Review of the refused-token audit wait (Git Issue #160): section 47 also names the scenario of a bearer token refused while the audit store never answers (both 403 at once).
- 2026-12-21 — Bernhard Cena — Section 42: the full test of the branch that makes the refused-token audit scenario wait for its entries, after its review (Git Issue #160).
- 2026-12-21 — George Dzavashvili — Manifest states (Git Issue #122): section 46 adds the rows of `game-manifests.qa.service`, `game-manifests.state.db`, `game-manifests.states.service` and `game-manifests.states.api` and cites R-55, with scenarios added in five of its files (two in the adopt feature); after the review the API scenarios keep only the wiring; section 23 adds the generator's rule by state, section 24 the drop reason and the `onPublished` report; section 29 pins `parent-app-contract` 1.3; section 34's rollback scenarios know migration 0039 and its guard; 52 scenarios added, 42 rewritten (the contract version, the new migration head), none removed.
- 2026-12-21 — George Dzavashvili — Manifest states with the audit log (Git Issue #122 after #63): section 47 adds the row of `audit-log.states.api` (four scenarios: a promote, a move back and a refused promote recorded, a Publish of a promoted language manifest recorded once) and its checks, R-54's coverage row names it, and section 46's paragraph counts 52 scenarios added.
- 2026-12-21 — George Dzavashvili — The Apps tab and the language app tools write the language manifest only (Git Issue #124): section 21 rewrites the overrides service, API and write tool scenarios over the language manifest and adds one assemble scenario, and section 46 drops game-manifests.expand.db; 3 scenarios added, 14 removed, 29 rewritten.
- 2026-12-22 — Bernhard Cena — Db command failure lines (Git Issue #152): `startup.service.feature` gains an outline on which failures get the database's description and which keep their own message, and `cli.service.feature` a row for `copy-export` failing to create its bundle folder (section 34).
- 2026-12-22 — Bernhard Cena — Review of the db command failure lines (Git Issue #152): the `startup.service` outline also shows drizzle's query error around a connection closed without a code as the database's (section 34).
- 2026-12-22 — Bernhard Cena — Review of the contract texts (Git Issue #152): `languages.tools.service.feature` reads `languages_create`'s input schema, whose `displayNameNative` has no default and says an empty or missing value takes the display name (section 11, which adds R-06 to the file's row).
- 2026-12-22 — Bernhard Cena — Section 42: the full test of the branch that makes the contract, the README and the db failure lines say what the API does, after its review (Git Issue #152).
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game (Git Issue #119): section 18 adds `apps.package.service.feature`, `apps.proposals.api.feature`, `apps.proposals.repository.feature` and `apps.proposals.service.feature`, section 15 counts the new scenarios of `content-items.package.service.feature` and `content-items.uploads.api.feature`, and section 39 names them for R-23.
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): section 18's `apps.proposals.repository.feature` removes only a named upload's proposal and `apps.proposals.service.feature` refuses to dismiss a replaced one (2 scenarios added).
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): section 18's `apps.proposals.service.feature` ignores a stale proposal (1 scenario added).
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game, review (Git Issue #119): section 15's `content-items.uploads.api.feature` keeps one scenario for the upload's schema wiring and drops the 2 that repeated the outcomes `apps.proposals.service.feature` and `content-items.package.service.feature` prove (2 scenarios removed, with the broken-schema ZIP fixture).
- 2026-12-22 — George Dzavashvili — AI pre-fill lands as a draft (Git Issue #120): section 18 adds the rows of `apps.drafts.service` (the rules, a token adopting nothing and proposed documents among them) and `apps.drafts.api` (the routes, session only, and a proposed document end to end), cites R-56 on them and on `apps.repository` (the drafts table and proposed documents on the mock and on Postgres) and `apps.write.mcp` (the tools' writes are drafts, a create is a proposed document, read with `draft`), and says what each proves; section 34's rollback scenarios know migration `0041_content-drafts`, and a new one shows a written draft makes its rollback need the flag; the R-25 row names `apps.drafts.service`, a new R-56 row lists its tests, and the introduction counts R-01 to R-56.
- 2026-12-22 — George Dzavashvili — AI pre-fill lands as a draft, second review (Git Issue #120): section 18 says `apps.repository` also proves a proposed document refused on accept once a person's document took its name and deleted with its app, and that the name and count rules of proposed documents are proved there only, the service feature's copies removed (two scenarios added, one removed).
- 2026-12-22 — George Dzavashvili — Create a language version from the library (Git Issue #55, R-57): section 13 adds `library.match.service.feature`, section 18 adds `apps.language-version.service.feature` and `apps.language-version.api.feature` and one scenario to `apps.write.mcp.feature` (the tool `app_contents_copy_to_language`), and section 39 maps R-57 to them.
- 2026-12-22 — George Dzavashvili — The review of Git Issue #55: 13 scenarios added and none removed; section 13's `library.match.service.feature` has 14 (pairings, the collision-suffix rule, a phoneme's slashes, one read of the sounds), section 18's `apps.language-version.service.feature` 17 (pairings, a choice needed and given, the pending draft named and superseded, a generated draft's source) with `apps.language-version.api.feature` (a proposed document's Location) and `apps.drafts.api.feature` (a draft summary's source) changed, and section 31's `logging.service.feature` 20 (an MCP tool name kept readable).
- 2026-12-23 — George Dzavashvili — Audit log of every change (Git Issue #118): section 47 adds `audit-log.changes.api.feature` and `audit-log.coverage.feature` and describes the change-entry scenarios of the repository, service and API files; section 27's `mcp.errors.service` gains two `onWrite` scenarios and the every-write-tool scenario checks one entry per storing tool; section 34's `rollback.db` gains the 0042 flag scenario; the R-42 and R-54 rows name them; after review, section 47 adds the one-entry-per-request, hung-store, people-by-user-id, token-id and timing-edge scenarios. After the merge-up with #55, section 47 describes the language-version audit checks in `apps.language-version.api`, `apps.write.mcp` and `audit-log.coverage`.
- 2026-12-23 — George Dzavashvili — Tokens can't change app-facing content without a person, the rest of Git Issue #83 (`specs/161-tokens-and-publish-rest`): section 13 adds `library.media-drafts.api.feature`, `library.media-drafts.repository.feature` and `library.media-drafts.service.feature` with a paragraph on what each proves, and `library.audio.mcp` and `library.image.mcp` expect drafts; section 15's `content-items.uploads.api.feature` refuses a contributor signed in, keeps every `upload` token uploading, and proves a contributor's upload rules with an `upload` token; section 18's `apps.activation.api`, `apps.service` and `apps.admin.mcp` refuse a token's activation and first schema version, the activation tool's scenarios removed; section 34's `rollback.db.feature` round-trips `0043_library-media-drafts`; sections 27 and 39 count 69 tools; section 39 adds R-58 and extends R-05; the media drafts rows count the list scenario, the language count of the repository contract and the propose leftovers; at the merge of `develop` (#118), `library.media-drafts.api.feature` checks that the audit entry of an accept or a discard names the draft and the asset, and a refused discard adds none.
- 2026-12-28 — George Dzavashvili — Git Issue #173: the traceability table gains R-62, tested in the web repository, and the introduction's range reads R-01 to R-62.
- 2026-12-28 — George Dzavashvili — A token's refused promote and move back (Git Issue #172): section 47's `audit-log.states.api` gains two scenarios and section 46's `game-manifests.states.service` four, and section 31's `contract` two (every key of the contract is a keyword; what the check finds), none removed; R-54's coverage row names them.
- 2026-12-28 — George Dzavashvili — Audit log screen (Git Issue #171): section 47 describes the scenarios of the person and kind-of-record filters and the check that every recorded write has exactly one kind of record, and the person and kind filters together on a page of one; section 31's `contract` gains the check of texts cut short and the rows for keys without a value.
- 2026-12-28 — George Dzavashvili — Reviewer roles (Git Issue #61): new section 48 (`review`), `reviewer-access.api.feature` in section 10, and the traceability row of R-59.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the reviews (Git Issue #61): sections 7 to 10, 32, 34 and 48 count and describe the scenarios for the setting, the conditional role change, token and deleted-language clean-up, the migration order, published games only and routers that cannot be listed.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the second security review (Git Issue #61): sections 8, 32, 33, 34 and 48 count and describe the scenarios for the live revision's games, languages and admins locked in a user write, `expectedRole`, the setting's refused values and a migration's number.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the third review (Git Issue #61): section 8 counts and describes the scenarios for the allowlist's one lock, an add by someone no longer an admin, and `expectedReviewLanguages`.
- 2026-12-29 — George Dzavashvili — Audio as a managed asset (Git Issue #39, `specs/162-audio-managed-asset`): section 13 adds `library.audio-versions.api.feature`, `library.audio-versions.repository.feature` and `library.audio-versions.service.feature` with a paragraph on what each proves, and its audio suites and `phonics.api.feature` (section 12) expect a replaced, removed or deleted recording to stay in the store; section 34's `rollback.db.feature` proves the backfill and the guarded down of `0045_audio-versions`, and `copy-plan.service.feature` the two moved tables, `copy-export.service.feature` and `copy-verify.service.feature` the rows of a deleted language and an earlier recording's missing file; section 11's languages features and `language-references.repository.feature` refuse to delete a language with recordings; section 39 adds R-60; the audio version and media draft suites cover a commit in doubt and whose bytes a shared file holds, `language-references.repository.feature` a real upload racing with the delete of its language, and the counts of the suites this branch changed are taken again.
- 2026-12-29 — George Dzavashvili — Audit log of role and language changes (Git Issue #178): sections 8 and 47 describe the scenarios of a change of access (users repository and service, audit log repository, service and API), section 34 the guard of `0046_audit-user-access`, section 31 what the contract's checks newly find and leave alone, section 47 the check that a kind of entry belongs to one kind of record, and the coverage row of R-54 names them.
- 2026-12-30 — George Dzavashvili — Review status of assets and recordings (Git Issue #40, `specs/174-asset-review-status`): section 13 adds `library.reviews.api.feature`, `library.reviews.mcp.feature`, `library.reviews.repository.feature` and `library.reviews.service.feature` with a paragraph on what each proves; `library.service.feature` and `language-assets.api.feature` prove that checks and the asset set read no reviews; section 12 adds `phonics.library-source.service.feature` (one asset read without its language); section 34 names the down of `0047_asset-reviews` and the language delete, and the traceability table has R-61.
- 2026-12-30 — George Dzavashvili — Rolling back to the live revision after a later attempt (Git Issue #182): section 24 says what the 9 new scenarios check (8 in `revisions.service.feature`, 1 in `revisions.rollback.api.feature`); none removed.
- 2026-12-30 — George Dzavashvili — Section 42 has the gates' results for rolling back to the live revision after a later attempt (Git Issue #182).
- 2026-12-30 — George Dzavashvili — The recording worklist (Git Issue #41, `specs/173-recording-worklist`): new section 49 (its service, API and MCP scenarios), one scenario each in `library.service` (§13) and `language-assets.service` (§20), R-63 in section 39, and 72 MCP tools.
- 2026-12-30 — George Dzavashvili — The recording worklist's full gates (Git Issue #41): new entry in section 42.
- 2026-12-30 — George Dzavashvili — The recording worklist after the review (Git Issue #41): section 49's checks cover rules already met, texts too long, waiting recordings, the paging and the refused parameters.
- 2026-12-30 — George Dzavashvili — A change of a user says which role the admin saw (Git Issue #183): section 8 describes the outline for a change without `expectedRole`.
- 2026-12-30 — George Dzavashvili — Section 42 has the full test of the branch `183-expected-role` (Git Issue #183).
- 2026-12-30 — George Dzavashvili — Groups in the API, slice 1 (Git Issue #65, `specs/065-group-access`): new section 50 (`groups.repository`, `groups.service`, `groups.api`, `groups.audit.api` and `groups.manifest-lock.db`) and the traceability row of R-64; section 46's `game-manifests.service` gains the refused delete of a manifest a group lists, section 34's `rollback.db` the down of 0048, and section 11's `languages.write.mcp` that a delete by a tool names the groups; section 33's `repositories.service` that the mocks never interleave a give with a delete of the manifest or its language.
- 2026-12-30 — George Dzavashvili — Section 42 has the gates' results for groups in the API, slice 1 (Git Issue #65).
- 2026-12-30 — George Dzavashvili — The one-off test failures stop (Git Issue #192): sections 1 and 3 say that every test's app is served on 127.0.0.1 only and how the server is started and closed, section 4 gives the Postgres suite's new limits (60 s for each scenario and each hook, 30 s for a connection), and section 38 lists the two feature files that check both.
- 2026-12-30 — George Dzavashvili — Section 42 has the full test of the branch `192-test-reliability` (Git Issue #192).
- 2026-12-30 — George Dzavashvili — What is to be created on the recording worklist (Git Issue #41, slice 3, `specs/191-worklist-placeholders`): section 49 adds its service scenarios and one API scenario, and `language-assets.service` (§20) one on what `checkMany` tells of a rule; no test is removed.
- 2026-12-30 — George Dzavashvili — Review assignments in the API, slice 1 (Git Issue #62, `specs/062-review-assignments`): new section 51 (`review-assignments.repository`, `.service`, `.api`, `.mcp` and `.lock.db`) and the traceability row of R-65; section 13 adds `library.reviews.unit.db.feature`, section 33's `language-references.repository` expects a deleted language to take its assignments; section 27 counts 75 tools; and section 34's `rollback.db` proves the down of 0049.
- 2026-12-30 — George Dzavashvili — Section 51 after the review of Git Issue #62 (70 scenarios, 13 added): what a range selects against the library's list, the same answer twice and from the next reviewer, a skip that names a recording, who may filter by reviewer, who answered, and which 409 it is; `review-assignments.lock.db` holds the repository's own insert open.
- 2026-12-30 — George Dzavashvili — Review assignments while `REVIEWERS_ENABLED` is off (Git Issue #62, `specs/196-review-assignments-gate`): the new `review-assignments.switch.api.feature` and an outline of the MCP file (section 51), the permission (section 7), and the contract and the tool catalogue in both states (sections 27 and 31).
- 2026-12-30 — George Dzavashvili — Test support guards: only connection waits are left out of the time-limit check, a typed jest.requireActual of supertest is caught, dispose() removes the local store when its pool fails to close, and eventually() waits 30 s under test:db (Git Issue #199).
- 2026-12-30 — George Dzavashvili — Build provenance, first part (Git Issue #58, `specs/058-build-provenance`): new `content-items.provenance.api`, `revisions.provenance.service` and `library.provenance.service`, scenarios for the record in sections 13, 15, 20, 24 and 34, the traceability row of R-66, and 76 MCP tools.
- 2026-12-30 — George Dzavashvili — Build provenance, after the review (Git Issue #58): 13 new scenarios (a failed publish leaves no library snapshot, capturing and keeping one, a published language that was emptied is still not deleted, the refusal's wording) in sections 11, 13, 15 and 24; none removed.
- 2026-12-30 — George Dzavashvili — Git Issue #200: `rollback.db` adds the lock timeout, `cli.service` the `MIGRATE_LOCK_TIMEOUT_MS` scenarios, `audit-log.api` checks the people an entry names and that no stored entry holds their email, `mcp.http.api` and `review-assignments.switch.api` check the off-state 404's path, and the requirement range reads R-01 to R-65.
- 2026-12-30 — George Dzavashvili — Merge of `develop` (Git Issue #199) into the release review fixes (Git Issue #200): section 1's scenario lines recounted on the merged tree.
- 2026-12-30 — George Dzavashvili — CDN purge (Git Issue #49): section 24 lists the Cloudflare purger scenarios and what the recording purger still covers; sections 39 and 41 say the purge was never tried on a real zone.
- 2026-12-30 — George Dzavashvili — CDN purge (Git Issue #49): the zone id rule and the start-up warning are tested.
- 2026-12-31 — George Dzavashvili — Merge of `develop` (Git Issues #199 and #200) into the CDN purge (Git Issue #49): the counts recounted on the merged tree.
- 2026-12-30 — George Dzavashvili — Section 51 (Git Issue #62, `specs/197-review-assignments-slice2`): 10 scenarios added and none removed: a done assignment is not cancelled, what changed since its review is assigned and says so, an item answered in part, and the same answer twice at once, on the mock and on Postgres; the lock scenario of a cancel after the last answer now expects the refusal.
- 2026-12-30 — George Dzavashvili — Merge of `develop` (Git Issues #200, #49 and #62, slice 2) into build provenance (Git Issue #58): the counts recounted on the merged tree, and the requirement range reads R-01 to R-66.
- 2026-12-30 — George Dzavashvili — Build provenance, after the second review (Git Issue #58): 3 scenarios added to `library.snapshots.repository.feature`, none removed: the newest library stays the latest, a clock that steps back within a day, and a snapshot the database refuses.
- 2026-12-31 — George Dzavashvili — Draft previews (Git Issue #57): sections 16 and 18 list the two new preview files, the repository scenario and `apps.current-document.service`; section 41 says what was seen once in a real browser.
- 2026-12-31 — George Dzavashvili — After the security review of Git Issue #57: section 16 checks that no audit entry holds a preview's token, that storing a preview removes the expired ones, and that everything the apps can read is the same before and after a preview; sections 12 and 13 gain the references looked up together, and `rate-limit.api` the limit of a draft preview's gameplay document.
- 2026-12-31 — George Dzavashvili — After the merge of Git Issue #58: section 16's `previews.draft.api` also compares each revision's provenance and every language's snapshots before and after a preview (Git Issue #57).
- 2026-12-31 — George Dzavashvili — The old publishing model's routes and rules are removed (Git Issue #45, part 1): 87 scenarios go with their code (sections 25 and 26 whole, and those of promote and demote, the rebuild port, the auto-add manifest and `autoAddedTo` in sections 8, 11, 14 and 15), 4 are rewritten, and 6 are added (the removed routes answer 404, the old tables keep their rows, the schema code generates no migration, a language's `games`, and users without an auto-add manifest).
