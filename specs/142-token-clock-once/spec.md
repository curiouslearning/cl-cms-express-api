# Feature Specification: MCP tokens read the clock once when a token is created (issue #142)

**Feature Branch**: `142-token-clock-once` (from `origin/develop` at `811a066`)

**Created**: 2026-12-18

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #142 in curiouslearning/cl-cms-express-api ("MCP tokens: read the clock once when creating a
token"). Creating an MCP token reads the clock twice, once for when it was created and once for when it ends. When the
clock moves between the two reads the token ends 90 days and 1 ms after it was created, and the API scenario "A
created token shows when it ends, 90 days later" failed once under heavy load (18 December).

**Issue**: #142 in curiouslearning/cl-cms-express-api; the folder number matches it. A bug fix, not a roadmap feature.

**Requirements touched**: R-04 (MCP tokens, which end 90 days after they are created). The requirement is unchanged;
the code now meets it whatever the clock does between two reads. No route, no table, no migration, no contract change.

**Scope**: this repository, `src/features/mcp-tokens` only. The same pattern in other features is listed in the
pull request, not changed here.

## Clarifications

### Session 2026-12-18 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: Which time is the token's creation time when the clock moves during the request? → A: **The one clock read
  taken for the creation.** `createdAt` is that read and `expiresAt` is that read plus 90 days, so the two always
  differ by exactly 90 days (DEVSPEC section 11.2, "A token ends 90 days after creation").
- Q: How is the fix proved, given a real clock rarely moves between two reads? → A: **A service scenario with a
  clock that advances 1 ms on every read.** With two reads the token ends 90 days and 1 ms after its creation (red);
  with one read, exactly 90 days (green).
- Q: Does anything else in `mcp-tokens` read the clock twice for two values that must agree? → A: **No.**
  `mcp-tokens.principal.ts` reads it once per check, and the list and delete paths do not read it. The sibling
  features `session` and `mcp-oauth` have the same pattern in places; they are listed in the pull request and left
  for their own issue (out of this issue's scope).
- Q: Does the DEVSPEC change? → A: **No.** It already says a token ends 90 days after its creation; the code now
  always does. The TESTSPEC counts the new scenario.

### Session 2026-12-18 (analyze, answered by the agent)

- Q: Does every FR have a task? → A: FR-001 and FR-002 in T001 (scenario first, then the service); FR-003 in T001
  (the existing service, API and repository scenarios pass unchanged); the TESTSPEC in T002.
- Q: Any repository or contract change? → A: None. The repository stores what the service gives it; the answer's
  shape is unchanged, so `docs/openapi.yaml` and the contract test are untouched.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A new token ends exactly 90 days after it was created (Priority: P1)

A member creates an MCP token. The token says when it was created and when it ends, and the end is exactly 90 days
after the creation, even when the server's clock moves while the token is being made.

**Why this priority**: it is the issue's whole purpose; a token that ends 1 ms late breaks the stated rule and made a
scenario fail at random.

**Independent Test**: create a token with a clock that moves forward on every read: the returned and stored end are
exactly 90 days after the creation.

**Acceptance Scenarios**:

1. **Given** a clock that reads "2026-12-11T09:00:00.000Z" and moves forward 1 ms each time it is read, **When** a
   member creates a token, **Then** the returned token was created at "2026-12-11T09:00:00.000Z" and ends at
   "2027-03-11T09:00:00.000Z", and the stored token ends at "2027-03-11T09:00:00.000Z".

### Edge Cases

- A clock that does not move (the existing scenario): unchanged, the token ends 90 days later.
- Tokens stored without an end (previous image): unchanged, listed as ending 90 days after their creation.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Creating a token MUST read the clock once and derive both `createdAt` and `expiresAt` from that read.
- **FR-002**: A created token's `expiresAt` MUST be exactly 90 days after its `createdAt`, in the answer and in the
  stored record.
- **FR-003**: Nothing else about tokens MAY change (routes, answers, storage, permissions).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The new scenario fails before the fix and passes after it.
- **SC-002**: The existing MCP token scenarios (service, API, repository, principal) pass unchanged.

## Assumptions

- The server clock is the injected `now` of the service (default `new Date()`); tests replace it.
