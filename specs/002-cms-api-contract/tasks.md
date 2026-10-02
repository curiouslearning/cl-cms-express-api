---

description: "Task list for 002-cms-api-contract"
---

# Tasks: CMS API contract

**Input**: Design documents from `specs/002-cms-api-contract/` (spec, plan, research, data-model, contracts,
quickstart) and the contract `docs/openapi.yaml`.

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/spa-cmsapi-mapping.md

**Tests**: MANDATORY (constitution Principle III).
- Each task includes the Gherkin scenarios and step definitions that cover its code, next to the code under
  `__tests__/`.
- Scenarios are written first and seen to fail inside the task, and the task is committed once it is green.
- Changed behaviour updates the existing scenarios in the same task.

**Organization**: grouped by user story (spec priorities), after a foundational phase. The contract check is last,
because `docs/openapi.yaml` already describes the end state.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies). Each one still lands as its own commit.
- **[Story]**: The user story the task belongs to (US1–US7). Setup, foundation and polish tasks have none.

## Commits (constitution Principle VIII)

- One task = exactly one commit, holding the task's code, its tests and its `[X]` in this file.
- typecheck, lint and test (including coverage ≥ 80%) MUST pass at every task commit, and `git revert <sha>` undoes
  exactly one task.
- Subject: `<type>(<feature>): <TaskID> <imperative summary>`. Body line:
  `Spec: specs/002-cms-api-contract/tasks.md#<TaskID>`.
- Spec artifacts and `docs/openapi.yaml` are committed as `docs(cms-api-contract): ...` before T001. Task commits
  are never squashed or rewritten; a later fix is a new task (D5).

---

## Phase 1: Foundational (blocking prerequisites)

**Purpose**: the error coverage and credential plumbing that every story builds on.

- [X] T001 [P] Map body-parser errors in `src/shared/http/error-handler.ts`:
  - `entity.too.large` → 413 `PAYLOAD_TOO_LARGE`;
  - `entity.parse.failed` → 400 `MALFORMED_JSON` (replacing the `SyntaxError` check);
  - `charset.unsupported` / `encoding.unsupported` → 415 `UNSUPPORTED_MEDIA_TYPE`.

  Add the codes to `src/shared/http/errors.ts` if needed. Scenarios in
  `src/shared/http/__tests__/error-handling.feature`: "A body over 100 kB is rejected with 413 in the error envelope"
  and "An unsupported charset is rejected with 415". (FR-014, SC-003, research R10)
- [X] T002 Generalise auth in `src/shared/auth/auth.ts`:
  - `CurrentUser.credential: 'session' | 'bearer'`;
  - an `AuthStrategy` returning `skip` | `deny` | user;
  - `createAuthProvider(strategies)` (first non-skip wins, `deny` → 401);
  - a `requireSession()` middleware (bearer → 403 "requires a signed-in session").

  Convert `src/features/users/users.auth.mock.ts` into `createTestHeaderStrategy({ users })`, giving credential
  `session`. Rewire `src/server.ts` and `test/support/test-app.ts`; behaviour is unchanged for now. Write new
  service-level scenarios in `src/shared/auth/__tests__/auth.service.feature` + `.steps.ts`, using fake strategies:
  - "The first strategy that recognises the request decides"
  - "A strategy that rejects its credential answers 401"
  - "No credential answers 401"
  - "A bearer credential is refused on a session-only route"

  (FR-008, FR-009 plumbing; R3)
- [X] T003 Rebuild `src/app.ts` around a mount table `{ path, access: 'public' | 'signed-in' | 'session', router }[]`.
  `access` selects the guards. Mark `/health`, `/api/learners` as `public`; `/api/users` and `/api/mcp-tokens` as
  `session`; the rest as `signed-in`. Export the table builder for tests. New scenarios in
  `src/shared/http/__tests__/access.api.feature` + `.steps.ts`:
  - "A path under /api that no resource owns is 404 even when signed out"
  - "Protected resources answer 401 to anonymous callers"

  (Edge cases; R11)

**Checkpoint**: the credential and access model is in place; the existing 132 scenarios still pass.

---

## Phase 2: User Story 1 - Sign in and out in development (P1) 🎯 MVP

**Goal**: the SPA can hold a real HTTP session against the mock allowlist (D3).

**Independent Test**: anonymous `GET /api/me` → sign in → cookie-only protected call → sign out → 401.

- [X] T004 [US1] Create the feature `src/features/session/`:
  - `session.types.ts` (`Session`, `SessionUser`);
  - `session.validation.ts` (`signInSchema`: exactly one of `email` | `role`);
  - `session.repository.ts` (the `SessionsRepository` port) and `session.repository.mock.ts` (in-memory);
  - `session.service.ts` (`whoAmI`, `signIn` by email or role, `signOut`; injected `generateId`, which is 32 random
    bytes as base64url, and `now`; a sign-in invalidates the previous session);
  - `index.ts` exports.

  Register `sessions` in `src/shared/data/repositories.ts`. Service scenarios in
  `src/features/session/__tests__/session.service.feature` + `.steps.ts`:
  - "Signing in by email creates a session for that user"
  - "Signing in by role picks the first allowlisted user with that role"
  - "Signing in again replaces the previous session"
  - "Emails that are not allowlisted cannot sign in"

  (FR-002, FR-003, FR-007; data-model §1)
- [X] T005 [US1] Add `src/features/session/session.routes.ts`:
  - `GET /api/me`, public, never 401;
  - `POST /api/session`, mounted only when `AUTH_PROVIDER=mock`; 201, with the `cl_cms_session` cookie set through
    `res.cookie` (`httpOnly`, `sameSite: 'lax'`, `path: '/'`, `secure` when `NODE_ENV=production`);
  - `DELETE /api/session`, 204, idempotent, clears the cookie.

  Then:
  - add `src/shared/http/cookies.ts` (parse one cookie);
  - add `createSessionStrategy` (cookie → session → allowlist re-check on every request);
  - remove `createMeRouter` and the `Me` type from `users` (moved to session);
  - add shared steps in `test/support/api-steps.ts` ("I sign in with a session as …", "I send the session cookie").

  API scenarios in `src/features/session/__tests__/session.api.feature` + `.steps.ts`: US1 scenarios 1–8, plus
  "Both an email and a role is a validation error" and "Signing out without a session still answers 204". Update the
  users scenario outline "The current user sees their own permissions" into the session feature.
  (FR-001, FR-002, FR-003, FR-004, FR-005)
- [X] T006 [US1] Make the test header test-only. `createApp` deps take `testIdentityHeader: boolean`, and
  `src/server.ts` passes `env.NODE_ENV === 'test'`. Remove `MOCK_AUTH_DEFAULT_USER` from `src/config/env.ts`,
  `src/server.ts`, `.env.example` and `README.md`; the README's auth section now points at
  `POST /api/session` and `docs/openapi.yaml`. Scenarios:
  - `src/config/__tests__/env.feature`: update "Defaults are applied when variables are absent" so its expected
    defaults no longer include the removed key;
  - `src/features/session/__tests__/session.api.feature`: "Outside the test environment the X-Mock-User header is
    ignored" (the app is built with `testIdentityHeader: false`).

  (FR-006; R5)

**Checkpoint**: US1 is fully usable from curl (quickstart §1).

---

## Phase 3: User Story 2 - Personal access tokens cannot escalate (P1)

**Goal**: bearer tokens work within their permission and never reach token or user management.

**Independent Test**: an `edit` token reads inventory and promotes, and gets 403 on `/api/mcp-tokens` and
`/api/users`.

- [X] T007 [US2] Add `findByHash(tokenHash)` and `deleteByOwner(email)` to `McpTokensRepository` and its mock
  (`src/features/mcp-tokens/mcp-tokens.repository*.ts`). Add `src/features/mcp-tokens/mcp-tokens.strategy.ts`:
  `createBearerStrategy`, which parses `Authorization: Bearer`, hashes and looks up the token, re-checks the owner on
  the allowlist, and caps the role (`edit` → `user`, `upload` → `contributor`, never above the owner). Wire it first
  in the strategy order in `src/app.ts`/`src/server.ts` and the test app; it takes precedence over the cookie. Add a
  shared step "I use a bearer token with permission … owned by …". Scenarios in
  `src/features/mcp-tokens/__tests__/mcp-tokens.api.feature`: US2 scenarios 1–5, plus "A bearer token takes precedence
  over a session cookie". (FR-008–FR-010)
- [X] T008 [US2] Wire the users service in `src/features/users/users.service.ts`:
  - `onRemoved(email)` → `mcpTokens.deleteByOwner`, called before the user row is deleted (in `src/app.ts`);
  - `defaultAutoAddManifest()` → the all-development manifest id (`manifests.allDevelopmentId`, added here with a
    service scenario in `src/features/manifests/__tests__/manifests.service.feature`);
  - in `src/features/users/users.validation.ts`, `autoAddManifest` becomes optional on create, and `""` → `null` for
    `note` and `autoAddManifest`.

  Scenarios in `src/features/users/__tests__/users.api.feature`:
  - "Removing a user removes their tokens" (US2-6)
  - "New users auto-add to the all-development manifest by default" (US7-1)
  - "An explicit null means no auto-add manifest"
  - "An empty note is stored as null"

  (FR-011, FR-015, FR-026; R9)

**Checkpoint**: SC-004 holds; tokens of removed users stop working.

---

## Phase 4: User Story 4 - See and drive content delivery (P2)

**Goal**: `GET /api/publishing` is the SPA's `DeliveryStatus`; rebuild and publish are separate, coalesced requests.

**Independent Test**: status → editorial change → publish pending → publish → succeeded.

- [X] T009 [US4] Replace the job port in `src/features/publishing/publishing.repository.ts` with the publisher port
  (data-model §8). Add `publishing.fixtures.ts` and rewrite `publishing.repository.mock.ts` as the deterministic
  state machine. Update `publishing.types.ts`, `publishing.validation.ts` (`rebuildRequestSchema`) and
  `publishing.service.ts` (`status` with `daysSincePublish`, `requestRebuild`, `requestPublish`,
  `scheduleRebuild(reason)`, `publicBaseUrl()`). In `publishing.routes.ts`, routes `POST /rebuild-requests` and
  `POST /publish-requests` (202 + `Location: /api/publishing`), and `GET /jobs/:id` is removed. Change-report
  manifests get `langCode: null`. Rewrite these scenarios:
  - `src/features/publishing/__tests__/publishing.api.feature`: US4 scenarios 1–4 and 6, plus "A publish request while
    one is pending is accepted";
  - `src/features/publishing/__tests__/publishing.service.feature`: "Days since the last publish come from the clock",
    "A rebuild moves the CMS revision ahead of the published one", "Publishing catches the public bucket up", "Nothing
    to report before the first publish".

  (FR-018, FR-019, FR-021; R6)
- [X] T010 [US4] Add an optional `onChange(reason)` dependency (default no-op) to the engines, languages, manifests
  and content-items services (`src/features/{engines,languages,manifests,content-items}/*.service.ts` + their
  `index.ts`). Call it after each successful mutation, with the reason strings from research R7. Wire every one to
  `publishing.scheduleRebuild` in `src/app.ts`. Scenarios: one api-level Scenario Outline in
  `src/features/publishing/__tests__/publishing.api.feature`, "Editorial changes schedule a rebuild and leave changes
  unpublished", with an Examples row per change kind (US4-5). (FR-020)

**Checkpoint**: the delivery banner data is complete.

---

## Phase 5: User Story 5 - Inventory and content lifecycle (P2)

**Goal**: correct lifecycle status codes and trimmed notes.

**Independent Test**: promote, preview and real demote, a demote conflict, an unknown id.

- [X] T011 [P] [US5] In `src/features/content-items/content-items.service.ts`, demoting a non-production item throws
  `ConflictError` (409). In `content-items.validation.ts`, `versionNotes` is trimmed (≤ 2000 after trimming). Update
  these scenarios in `src/features/content-items/__tests__/content-items.api.feature`:
  - "Only production items can be demoted" now expects 409;
  - add "Version notes are trimmed when saved";
  - add "Promoting or demoting an unknown item answers 404";
  - add "A language pack can be promoted while its engine is still in development" (spec edge case; POC behaviour).

  (FR-022, FR-023, SC-003)
- [X] T012 [P] [US5] Verify the engine orientation contract in `src/features/engines/__tests__/engines.api.feature`:
  add "Contributors cannot change orientation" and "An unknown orientation is a validation error" if they are
  missing, and change any code they reveal in `engines.routes.ts`/`engines.service.ts`. (US5-6)
  *Done:* both scenarios were already in the baseline ("Contributors cannot change engines", "Rejecting an unknown
  orientation"). Added "Every documented orientation is accepted and kept" and "Changing orientation of an unknown
  engine answers 404"; no code change was needed.

---

## Phase 6: User Story 6 - Curate manifests with live resolution (P2)

**Goal**: manifests expose `publicUrl` and `null`s, and the all-development manifest is reconciled automatically.

**Independent Test**: promote the last development pack of a tile and it leaves all-development; demote it and it
returns.

- [X] T013 [US6] Changes to manifests:
  - `src/features/manifests/manifests.service.ts`: summaries and details output `langCode: null` for `other`, entry
    `bookSlug: null` for two-tier engines, and `publicUrl` from a `publicBaseUrl()` dependency (wired to the publisher
    in `src/app.ts`);
  - `manifests.validation.ts`: accept `null` or `""` for `langCode`/`bookSlug`; `userType` stays free text
    (`""` → `null`), with no enum;
  - `manifests.types.ts`: updated to match.

  Scenarios in `src/features/manifests/__tests__/manifests.api.feature`: "Summaries include the public URL",
  "Absent values are null", "Any non-empty user type text is accepted". Update existing expectations that used
  `""`. (FR-015, FR-024; R13)
- [X] T014 [US6] Add `src/features/manifests/manifests.reconcile.ts` and `manifestsService.reconcileAllDevelopment()`
  (research R8). Reconciliation writes through the repository and never calls `onChange`, so it cannot loop. In
  `src/app.ts`, the content-items `onChange` is wired to reconcile, then `scheduleRebuild`. Add an
  exported `startCms(deps)` that reconciles once; `src/server.ts` awaits it before `listen`, and
  `test/support/test-app.ts` awaits it too. Scenarios:
  - service level, `src/features/manifests/__tests__/manifests.service.feature`: "Reconciliation lists exactly the
    tiles with something in development", "Reconciliation creates the protected manifest when it is missing",
    "Reconciliation does not write when nothing changed";
  - API level, `manifests.api.feature`: "Promoting the last development pack removes the tile from all-development",
    "Demoting brings it back".

  (FR-025; US6-4, US6-5)

---

## Phase 7: User Story 7 - Administer users and reserve slugs (P3)

**Goal**: slug shapes the SPA needs.

**Independent Test**: list reserved engines with `engine` details; list and reserve core slugs on the flat
collection.

- [X] T015 [US7] Changes to engines and slugs:
  - `src/features/engines/engines.types.ts`/`engines.service.ts`: `ReservedEngine.engine: Engine | null`;
  - `engines.repository*.ts`: `findCoreSlugReservations(engineSlug?)`;
  - `engines.routes.ts`: a new `createCoreSlugsRouter` with `GET /api/core-slugs?engineSlug=` and
    `POST /api/core-slugs` `{ engineSlug, slug, confirmed }` (201 + Location), and the nested
    `/api/engine-slugs/:engineSlug/core-slugs` routes are removed;
  - mount it in `src/app.ts`.

  Move or rewrite the core-slug scenarios in `src/features/engines/__tests__/engines.api.feature`, and add:
  - "Reserved engines include the engine once initialized"
  - "Core slugs can be listed across engines"
  - "Core slugs can be filtered by engine"

  (FR-016, FR-027; US7-5, US7-6; R1)
  *Done, plus:* the reservation `Location` headers pointed at URLs nothing served, so this task also adds
  `GET /api/engine-slugs/{slug}` and `GET /api/core-slugs/{engineSlug}/{slug}` (documented in `docs/openapi.yaml`).

---

## Phase 8: Polish and the contract check

- [X] T016 Add the `yaml` devDependency (`package.json`, `package-lock.json`). Add
  `src/shared/http/__tests__/contract.feature` + `.steps.ts`, which loads `docs/openapi.yaml`, walks the mount table
  from T003 (`router.stack[].route.path` / `.methods`, `:param` ↔ `{param}`), and asserts:
  - "Every mounted route is documented"
  - "Every documented route is mounted"
  - "Each operation's security matches its mount's access level": `public` ↔ `[]`, `signed-in` ↔ the global cookie +
    bearer default, `session` ↔ cookie only.

  Fix any divergence in the same task, in the docs or the code, whichever is wrong against the spec.
  (FR-012, FR-013, SC-001, SC-002; R11, R12)
- [X] T017 Run the `quickstart.md` walkthrough against `npm run build && npm start` (with
  `NODE_ENV=development`), and fix any doc drift in `specs/002-cms-api-contract/quickstart.md`,
  `contracts/spa-cmsapi-mapping.md` and `README.md` (a pointer to `docs/openapi.yaml`). Add scenario
  "The built server reports who is signed in" if a gap is found, in
  `src/features/session/__tests__/session.api.feature`. (SC-005)
  *Done:* every quickstart step behaved as documented against `npm run build` + `node dist/server.js`
  (`NODE_ENV=development`), and `X-Mock-User` was ignored there. No scenario gap was found. The README's stale
  endpoint table (it still listed `/api/publishing/jobs`) was replaced with a summary pointing at the contract.

---

## Dependencies & Execution Order

- **Phase 1** (T001–T003) blocks everything. T001 is independent of T002 and T003; T003 depends on T002.
- **US1** (T004 → T005 → T006) depends on T002 and T003.
- **US2**:
  - T007 depends on T002, T003 and T005 (session-only rules are observable only once sessions exist);
  - T008 depends on T007 (`deleteByOwner`).
- **US4**: T009 depends on Phase 1; T010 depends on T009.
- **US5**: T011 and T012 depend only on Phase 1 and are independent of each other.
- **US6**:
  - T013 depends on T009 (`publicBaseUrl`);
  - T014 depends on T010 (the `onChange` wiring) and T008 (`allDevelopmentId`).
- **US7**: T015 depends on T003 (the mount table).
- **Polish**: T016 depends on every route-changing task (T003, T005, T009, T015); T017 depends on all of them.

Suggested serial order: T001, T002, T003, T004, T005, T006, T007, T008, T009, T010, T011, T012, T013, T014, T015,
T016, T017.

### Parallel opportunities

- T001 can run alongside T002.
- T011 and T012 can run alongside each other and alongside T009.

Parallel tasks still land as separate commits, and only one agent works in this tree at a time (MIGRATION.md §4).

---

## Implementation Strategy

1. **MVP**: Phase 1 + US1. The SPA can sign in over HTTP.
2. **Security**: US2 (tokens), so no insecure intermediate state reaches review.
3. **Data completeness**: US4 → US5 → US6 → US7.
4. **Contract lock**: T016 makes contract drift a failing test from then on.

Checkpoints are agent self-checks, not review stops. Stop only on a real spec gap.

## Notes

- The SPA mapping (`contracts/spa-cmsapi-mapping.md`) and `docs/openapi.yaml` are already written for the end
  state; tasks change code toward them, and T016 enforces them.
- Out of scope (do not start): uploads, icons, preview (spec 003); env files, logging, rate limiting, health
  live/ready, CORS lists (spec 004).

---

## Fixes found during implementation (D5: each fix is a new task with its own commit)

- [X] T018 Anchor `data/` to the repository root in `.gitignore` (`/data/`) so `src/shared/data/` is no longer
  ignored, and track `src/shared/data/repositories.ts`. That file was never committed, so a clean checkout of
  `168ad31` through T004 does not compile. It is committed here with its current content, including the `sessions`
  registration that belonged to T004. Found while staging T004.

## Fixes from the QA pass (2026-10-02)

- [X] T019 (QA) Missing role-guard tests: mutation testing removed the editor guard from 7 operations without any
  test failing. `requireRole` now tags its handler with `allowedRoles`. The contract test derives each route's
  effective roles (router-level plus route-level guards, intersected; all roles for signed-in mounts without a
  guard; none for public mounts) and requires them to equal the operation's `x-roles`. A contributor-403 outline
  covers `DELETE /api/content-items/superseded`, `PATCH /api/content-items/{id}`,
  `POST /api/content-items/{id}/demotion`, `PATCH`/`DELETE /api/languages/{code}` and `PATCH`/`DELETE
  /api/manifests/{id}`. Mutation check: dropping the guard from `PATCH /api/languages/{code}` now fails 2 scenarios.
- [X] T020 (QA D7) The inventory's `langCode` filter was case-sensitive although codes are stored lower-case. It is
  now lower-cased. Scenario "The language filter ignores case" (seen failing first).
- [X] T021 (QA coverage) A tampered, unknown or malformed (bad percent-encoding) session cookie reads as anonymous:
  `/api/me` reports `authenticated: false`, and protected routes answer 401. Coverage-only: the behaviour was already
  correct, so the outline passed on the first run.
- [X] T022 (QA D5, docs) Add `review-notes.md` for the PR reviewer. It explains that `main` (`168ad31`, `332e9a8`)
  and the commits up to 002 T004 do not build from a clean checkout without `repositories.ts` from T018 (`419a28c`),
  that T004 is split across `6368b7b` and `419a28c`, and the other known history notes. No history is rewritten.
- [X] T023 (QA D3 and branch layout, docs) Correct the idempotency-gap section of `review-notes.md`: settings are
  now applied only after the last fence (003 T025), the fence-1 → fence-3 window includes real asynchronous blob
  I/O, and fence 3 → claim completion is still check-then-act. State the B-LATER-1 requirement: the settings
  upserts, the insert and the claim completion in one transaction that verifies claim ownership. Add a "How to
  review and merge" section: 002 T019–T023 and 003 T014–T028 exist only on `004-production-hardening`, so the stack
  merges as that branch, not as 002 or 003 alone; task IDs repeat across specs (use the `Spec:` trailer); and the
  revert couplings (002 T022 → T023 on `review-notes.md`, 003 T022 → T023 → T025, 004 T010 → T011).
- [X] T024 (QA M2, docs, from T023) The specific revert orders in `review-notes.md` were wrong: QA's scratch
  revert, repeated in a scratch clone of `337286a`, shows that only strict newest-first reverts cleanly across the
  interleaved stack. Isolated reverts of `95c1965`, `ed92393`, `410d0b5` and `2741dec` conflict. The "Revert
  coupling" list is replaced by that rule, with the two reasons (`tasks.md` appends, files shared across specs) and
  the main couplings across specs. The notes now state that Principle VIII's "revertable without conflicts" holds
  only in history order, as input for the constitution decision M9. The branch table now includes the newest tasks,
  and QA's accepted minor 3 (part of a token on an unresolved 404 path) is noted as a known issue.
