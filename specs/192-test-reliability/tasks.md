# Tasks: The one-off test failures stop

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III); scenarios first, seen red. One commit per task: its code, its
tests and its `[X]`.

**Gates**: fast mode per commit; the full gates once at the end (T004).

## Phase 1: User Story 1

- [X] T001 [US1] `test/support/test-server.ts` (an HTTP server on 127.0.0.1, the supertest entry, `withTestServer`)
  with `test/support/__tests__/test-server.service.feature`; `test/support/test-app.ts` gives each context one such
  server, started in `ready` and closed by an awaited `dispose()`; every test file that called supertest or
  `createServer(ctx.app)` itself uses the helper; a scenario refuses a new one. Red first. The move and the guard are
  one task: the guard is red until the last file has moved.

## Phase 2: User Story 2

- [X] T002 [US2] `jest.db.config.ts` `testTimeout` 60 s; `test/support/database.ts` `connectTimeoutMs` 30 s, also for a
  context's own pool; the ten step files with `jest.setTimeout(30_000)` go to 60 s; a scenario checks the limits.
  The 27 s pause of the issue is repeated by hand.

## Phase 3: Living documents and full gates

- [X] T003 `docs/specs/TESTSPEC.md` sections 1, 3, 4 and 38: how the test server is started, the limits, the new
  feature file; fragment `docs/specs/changes/192-testspec.md`. PRD, DEVSPEC and UISPEC are unchanged.
- [X] T005 [US1] Found by the host run of T004: "a 9 MB body without a token is 401" fails with `write ECONNRESET` on
  macOS. The API answers without reading the body and Node closes the connection while the client still writes. In a
  probe of 400 requests each on macOS, 86 failed the old way, 263 with one server per context, 0 with
  `Connection: keep-alive` (Linux: 0 every way). `request` in `test/support/test-server.ts` sends that header; a
  scenario in `test-server.service.feature` checks it; TESTSPEC sections 3 and 38.
- [X] T004 The full gates once in Docker and the mock suite once on the macOS host; numbers in
  `docs/specs/changes/192-testspec-42.md`.

## Phase 4: Findings of the independent review

Finding 8 was accepted as it is. T006 to T013 are one commit per finding (T013: findings 9 and 10, one section).

- [X] T006 Finding 1. The clean-up hooks of the five `src/shared/db/__tests__/` files that make a scratch database
  (`copy`, `rollback`, `register-library`, `scripts`, `backfill-packs`) may take 120 s, not 30 s.
- [X] T007 Finding 2. The clients those five files open on the scratch database wait `TEST_CONNECT_TIMEOUT_MS` (30 s)
  for a connection, not 5 s. The 1 s and 2 s waits in `client.db`, `startup.db` and `client.service` stay: they test
  a connection that fails.
- [X] T008 Finding 3. The 60 s limit is Jest's, for each scenario and for each hook, not for each step: FR-005, the
  `test-limits` feature, TESTSPEC section 4 and the change-log fragment say so.
- [X] T009 Finding 4. The time-limit guard also reads `…_TIMEOUT_MS` constants (a hook's limit; not a wait for a
  connection) and looks in `test/` too. Red on the tree before T006: it names exactly those five files.
- [X] T010 Finding 5. The supertest guard also catches re-exports, a bare `import`, a template-string `require`,
  `jest.requireActual`, files inside the package and `superagent`; `listen` may name 127.0.0.1 in any quotes and next
  to a nested call, and a 127.0.0.1 inside its callback no longer counts. The failure names the remedy. 12 rows added
  to the outline, 9 of them red first.
- [X] T011 Finding 6. `dispose()` closes the server, then the context's own pool (now awaited), then deletes the local
  object store's directory, so no request is left without what it uses.
- [X] T012 Finding 7. "Closed" is checked with `server.listening`, not by connecting to the freed port, which another
  program may have taken by then; the same for the server of `withTestServer`.
- [X] T013 Findings 9 and 10. `spec.md` has a follow-up issue ready to file: the unexplained failures and
  `eventually()`'s 3 s.
- [X] T014 `develop` merged, then the full gates again in Docker on the merged tree; numbers in
  `docs/specs/changes/192-testspec-42.md`. The stamp follows as the last commit.
