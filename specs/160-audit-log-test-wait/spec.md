# Feature Specification: The refused-token audit scenario waits for its entries (issue #160)

**Feature Branch**: `160-audit-log-test-wait` (from `origin/develop` at `65ce9c2`)

**Created**: 2026-12-21

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #160 in curiouslearning/cl-cms-express-api ("Flaky test: the refused-token audit scenario reads
the log before the background writes land (test-db only)"). On PR #159's CI (21 December, job `test-db (shard 1/4)`)
the scenario "A bearer token refused on publish and on rollback is recorded as refused, with its owner and no token
(decided 2026-12-19)" read `GET /api/audit-log` and found `total` 0 instead of 2. The API writes those two entries in
the background (#63's T016), and the scenario reads the log straight away.

**Issue**: #160 in curiouslearning/cl-cms-express-api; the folder number matches it. A bug fix in a test, not a roadmap
feature.

**Requirements touched**: R-54 (the audit log: every Publish and rollback, a refused bearer token included, leaves one
entry). The requirement is unchanged; its scenario now proves it on every run. No product code, route, answer, table,
migration or contract change.

**Scope**: this repository, the test support (`test/support/api-steps.ts`) and the one scenario
(`src/features/audit-log/__tests__/audit-log.publish.api.feature`), plus the TESTSPEC.

## Clarifications

### Session 2026-12-21 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: Should the test wait, or the API? → A: **The test.** The API answering the refused token's 403 without waiting
  for its entry is #63's decision (T016, `d20c244`; DEVSPEC section 40: "a slow or hung audit store cannot hold the
  refusal"), and the scenario "A bearer token is refused without waiting for the audit store" pins it. Only the
  scenario that reads the entries assumed they were already stored.
- Q: How does the scenario wait? → A: **A shared step sends the GET again until the field holds the value**:
  `When I GET "<url>" until the response field "<path>" equals <json>`. It runs the request and the check inside
  `eventually` (`test/support/database.ts`, every 50 ms for up to 3 s), so each try reads a fresh answer; checking the
  answer already received again would never see an entry that lands later (the issue's point). The scenario's other
  checks then read that last answer, as before.
- Q: Is 3 s enough, and does a lost entry still fail? → A: **Yes to both.** The recorder tries 3 times, waiting 200 ms
  and then 1000 ms between tries (`audit-log.service.ts`), so an entry stored on its last try lands after about 1.2 s
  plus the writes. An entry that never lands makes the step fail after 3 s with the count it last read (`Expected: 2`,
  `Received: 0`), as the scenario fails today.
- Q: How is the fix proved, when the race is rare? → A: **Red with a mutation that is not committed.** With the
  recorder waiting 300 ms before each write, the scenario as it is fails on both runners (`npm test` and
  `npm run test:db`) with `total` 0; with the new step it passes on both. The mutation is then undone and the audit-log
  scenarios pass on both runners without it. A permanently slowed store in the scenario would change what it sets up;
  out of the issue's scope.
- Q: Does any other scenario read something the API writes in the background? → A: **No.** The only `void` call in
  `src` that writes to the database is this one (`revisions.routes.ts:28`); the others clean up temporary upload files
  (`multipart.ts`) or chain a lock (`keyed-lock.ts`). The scenario at line 147 (a hung store) reads no entry.
- Q: Which documents change? → A: **TESTSPEC only.** Section 47's sentence on the scenario says it reads the log again
  until both entries are there, because they are written in the background; section 42 gets the full test's entry.
  The scenario count, the step-file count and the requirement rows are unchanged. PRD, DEVSPEC (section 40 already
  says the entry is not awaited) and UISPEC are unchanged; `docs/openapi.yaml` too.

### Session 2026-12-21 (analyze, answered by the agent)

- Q: Does every FR have a task? → A: FR-001 and FR-002 in T001 (red with the mutation, then the step and the
  scenario's line); FR-003 in T001 (no file under `src/` other than the feature file); the TESTSPEC in T002 and in the
  last task (section 42, after the review).
- Q: Does the new step change any other scenario? → A: No. It is a new step; the plain `I GET "<url>"` step and every
  scenario that uses it are unchanged.

### Session 2026-12-21 (the independent review's findings, answered by the agent)

- Q: Do the item checks still depend on the background writes? → A: **They did; now they don't (T003).** Both entries
  carry one time, so the list orders them by when their inserts landed; with only the publish write late, the publish
  came first and `items.0` failed. And `findPage` counts and lists in two parallel queries, so a read can count 2 and
  list 1. After the wait, the scenario reads `?kind=rollback` and `?kind=publish` on their own: one entry each.
- Q: Does TESTSPEC section 47 describe every scenario of the file? → A: **Not the hung-store one; it does now (T004).**
- Q: Are the step's failure messages clear? → A: **Now they are (T005):** the expected value is parsed once, before the
  wait, and the check shows the answer's status with the field.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The audit-log scenarios pass on every run (Priority: P1)

A developer opens a pull request. CI runs the API scenarios on Postgres. The scenario for a refused bearer token's
audit entries passes whether the API stores the entries before or shortly after the scenario reads the log, so no
pull request fails at random on it.

**Why this priority**: it is the issue's whole purpose; until it is fixed, any pull request's `test-db` job can fail on
it and needs a re-run.

**Independent Test**: delay the recorder's writes by 300 ms (not committed): the scenario still passes, and it fails
without the new step.

**Acceptance Scenarios**:

1. **Given** the two refused-token entries are stored a few hundred milliseconds after the 403s, **When** the scenario
   reads the audit log, **Then** it reads it again until both are there, then reads and checks each kind on its own.
2. **Given** the entries are never stored, **When** the scenario reads the audit log, **Then** it fails after 3 s,
   showing the count it last read.

### Edge Cases

- The entries are already stored at the first read (the usual case, and always on mocks): the first try passes, no
  wait.
- An entry stored on the recorder's second or third try (after about 200 ms or 1.2 s): inside the 3 s, and possibly
  after the other entry. Both carry one time (the test clock is fixed), so the list would order them by when they
  landed: each is checked in a read of its own kind, not by its place in the list.
- One read of the list counts and lists in two parallel queries (`findPage`), so it can count 2 while listing 1: the
  entries are checked in reads made after the wait has seen both.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The scenario MUST read `GET /api/audit-log` again, every 50 ms for up to 3 s, until it reports both
  entries, then check each entry in a read of its own kind (`?kind=rollback`, `?kind=publish`), so the order the
  entries land in does not matter.
- **FR-002**: The scenario MUST still fail when the entries never arrive, with the count it last read.
- **FR-003**: No product code, route, answer or stored data MAY change; the scenario "A bearer token is refused
  without waiting for the audit store" stays as it is.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the recorder's writes delayed 300 ms, and with only the publish write delayed 300 ms (mutations,
  not committed), the scenario fails before the fix and passes after it, on mocks and on Postgres.
- **SC-002**: Without the mutation, every audit-log scenario passes on both runners; the scenario and test counts are
  unchanged.

## Assumptions

- `eventually`'s defaults (3 s, every 50 ms) are kept; the helper is already used the same way in
  `test/support/mcp-steps.ts` and two `*.db.steps.ts` files.
