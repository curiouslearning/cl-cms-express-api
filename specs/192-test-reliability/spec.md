# Feature Specification: The one-off test failures stop (issue #192)

**Feature Branch**: `192-test-reliability` (from `origin/develop` at `cde17b67`)

**Created**: 2026-12-30

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #192 in curiouslearning/cl-cms-express-api ("Tests: stop the one-off failures (test server on
127.0.0.1, Postgres timeouts)"). Now and then a test run fails once and passes on a rerun. Two causes were found, both
in the test setup.

**Issue**: #192 in curiouslearning/cl-cms-express-api; the folder number matches it. Test reliability, not a roadmap
feature.

**Requirements touched**: none. No product code, route, answer, table, migration or contract changes.

**Scope**: this repository: `test/support/`, the test files that send HTTP requests, `jest.db.config.ts` and the
TESTSPEC.

## Clarifications

### Session 2026-12-30 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: When does the context's server start listening? → A: **Inside `ctx.ready`**, which every scenario already awaits
  before its first request. Node binds to a named address asynchronously, so the port is not known when
  `createTestContext` returns, and supertest starts its own server on every address when it is given one that does not
  listen yet. The shared `request` helper therefore refuses a server that is not listening on 127.0.0.1.
- Q: What about tests with a small Express app of their own, without a context? → A: **`withTestServer(app, use)`**
  starts a server on 127.0.0.1 for one exchange and closes it.
- Q: How is a context's server closed? → A: **By `dispose()`, which now returns a promise that every caller awaits.** A
  step that replaces the scenario's context disposes of the old one first.
- Q: How is the binding tested on Linux and macOS alike? → A: A context's server must report 127.0.0.1 as its address
  (fails on both systems without the binding), and a test server asked for a port another listener holds on 127.0.0.1
  must be refused with `EADDRINUSE` (without the binding, macOS lets both listen). Linux refuses that port either way,
  so the first check is the one that guards CI.
- Q: Does anything depend on the old time limits? → A: **Yes, ten step files.** They set `jest.setTimeout(30_000)`
  to get more than the 20 s default, which would now cut the Postgres suite's 60 s to 30 s for them. They go to 60 s.
  No scenario expects a connection to time out after the test pool's 5 s.

### Session 2026-12-30 (analyze, answered by the agent)

- Q: Does every FR have a task? → A: FR-001 to FR-004 in T001, FR-005 in T002, the TESTSPEC in T003, the full gates in
  T004.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A test only ever talks to its own app (Priority: P1)

A developer runs the tests on a Mac where other programs listen on 127.0.0.1. No request of a test reaches one of
those programs, so no test fails with `socket hang up` or another program's answer.

**Independent Test**: the scenarios of `test/support/__tests__/test-server.service.feature`.

**Acceptance Scenarios**:

1. **Given** a test context, **When** it is ready, **Then** its server listens on 127.0.0.1 only.
2. **Given** another listener on a port of 127.0.0.1, **When** a test server is started on that port, **Then** it is
   refused instead of sharing the port.
3. **Given** a test context, **When** it is disposed of, **Then** its server no longer listens.
4. **Given** a test file that hands a bare app to supertest, **When** the tests run, **Then** a test names that file.

### User Story 2 - A slow Postgres does not fail `test:db` (Priority: P2)

The database stalls for some seconds during `npm run test:db`. The step waits and passes; when it does fail, the
cleanup does not add a second error that hides the first.

**Independent Test**: pause the throwaway Postgres for 27 s while an API scenario runs.

**Acceptance Scenarios**:

1. **Given** a database that stalls for 27 s, **When** a scenario runs, **Then** it passes.

### Edge Cases

- A context disposed of before it was ready: its server is closed once it listens.
- An answer sent before a large body was read: the request keeps its connection, so the answer arrives (T005).
- A request still open when its context is disposed of: its connection is dropped, so the cleanup cannot hang.

## Requirements *(mandatory)*

- **FR-001**: A test context MUST have one HTTP server, bound to 127.0.0.1, and send every request to it.
- **FR-002**: The server MUST be closed when the context ends.
- **FR-003**: No test file other than the shared helper MAY load supertest or superagent except for types, and no test file MAY
  listen without naming 127.0.0.1; a test MUST enforce both.
- **FR-004**: No file under `src/` other than test files MAY change; Jest's workers and the npm scripts stay as they
  are.
- **FR-005**: `npm run test:db` MUST allow 60 s for each scenario and for each hook, and the test pool MUST wait 30 s
  for a connection. No test file may set a lower limit of its own for either.

## Success Criteria *(mandatory)*

- **SC-001**: The new scenarios fail with the 127.0.0.1 binding taken out, and pass with it.
- **SC-002**: The full gates pass in Docker, and the whole mock suite passes once on a macOS host.
- **SC-003**: The two scenarios that failed in the 27 s pause (`session.firebase.api`) pass in a repeat of it.

## Follow-up issue to open

Not in this change. The issue below is ready to file; nobody has filed it yet.

**Title**: Tests: one-off failures not explained by #192

**Body**:

> #192 fixed two causes of tests that fail once and pass on a rerun. These are left:
>
> - **`activity-library.api` (API)**: failed once; no cause found. It passed in a run with the Postgres container paused
>   for 27 s, in one with the container held to 0.1 CPU, and in every full run of #192.
> - **`DocumentForm` and `PreviewDialog` specs (web, cl-cms-react-app)**: one-off failures; no cause found.
> - **`eventually()` (API, `test/support/database.ts`)**: gives up after 3 s by default. A Postgres that stalls for
>   longer can still fail the scenarios that use it, although a scenario may now take 60 s. Decide whether the default
>   goes up under `npm run test:db`.
>
> **Done when**: each is explained and fixed, or closed with the evidence that it no longer happens. When one fails
> again, keep the full log: the failing step, the error and what else the machine was running.
