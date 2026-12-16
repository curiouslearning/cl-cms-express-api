# Feature Specification: The contract lists every error code the API sends

**Feature Branch**: `110-error-codes` (from `origin/develop` at `9d981a3`)

**Created**: 2026-12-16

**Status**: Ready (clarified, analyzed)

**Input**: Git Issue #110 "API contract: error codes missing from the list" (labels `api` and `web`, no milestone),
found while closing #76. Goal: the API contract's list of error codes names every code the API sends. Parts: add the
missing codes to the enum and a check that every code the API sends is listed (API); refresh the contract snapshot and
remove the workaround (web); update the DEVSPEC and TESTSPEC where they describe the contract check.

**Issue**: #110 in curiouslearning/cl-cms-express-api; the folder number matches it. The web app's part has its own
folder, `specs/110-error-codes/` in cl-cms-react-app, and its own pull request after this one merges.

**Requirements touched**: R-41 (one error envelope; the API matches its OpenAPI contract). No new id, no requirement
changes.

## Overview

`docs/openapi.yaml` names the codes the error envelope `{ error: { code, message, details? } }` can carry in the
`Error` schema's `code` enum: 25 codes. The API sends 44. The 19 missing ones are the apps feature's codes
(`CONTENT_INVALID`, `SCHEMA_FETCH_FAILED` and ten more, most of them described in the operations' text), the
requirements feature's `REQUIREMENTS_REVISION_CONFLICT`, the shared `REFERENCED`, `SERVICE_UNAVAILABLE`,
`INVALID_TRANSITION` and `CORRUPT_STATE`, and the two generic codes the error handler gives to other middleware's
errors (`UNAUTHORIZED`, `CLIENT_ERROR`). The contract test checks the codes of one folder only (revisions), which is
how the gap grew. The web app checks its fixtures against the contract and has to set two of the codes aside.

This change adds the 19 codes to the enum and replaces the revisions-only check with one over all of the API's source
that works both ways: every code the API sends is listed, and every code listed is sent.

## Clarifications

### Session 2026-12-16

Answered by the implementing agent from the issue, the code at `9d981a3` and the living documents (no human review
stop, per `CLAUDE.md`).

- Q: Which codes go in the enum? → A: Every code the API can send in the error envelope: the 25 listed and the 19 found
  missing (see [contracts/error-codes.md](contracts/error-codes.md)), the two generic codes `UNAUTHORIZED` and
  `CLIENT_ERROR` included. Codes that never travel in the envelope stay out: MCP tool error codes
  (`TOOL_ERROR_CODES`), OAuth error bodies (RFC 6749 shape), MCP's JSON-RPC transport errors, revision warning codes
  (their own enum) and a stored revision's error code such as `PUBLISH_TIMED_OUT` (free text in `RevisionListItem`).
- Q: How does the check know which codes the API sends? → A: It reads every TypeScript file under `src/`, in every
  folder, leaving out the `__tests__` folders (every test file is in one, and test helpers make up codes such as
  `SECRET_CAUSE`). A code counts when it is the first string an error's constructor (`super`, `new AppError`,
  `CodedConflictError`, `UnprocessableEntityError`) or the error handler's `envelope` gets, after an optional status;
  in `src/shared/http/error-handler.ts` every code written counts, because it also picks codes by status (the generic
  ones). A code passed as a variable is not seen: that is right for `OAuthError` (not the envelope), and the state
  machine tool's `error.code` is `INVALID_TRANSITION`, which is written in `state-machine.error.ts`.
- Q: Does the check also refuse a listed code that the API never sends? → A: Yes. The old scenario pinned the exact
  list of revisions codes so it could not pass on an empty search; for 44 codes the enum itself serves as that list.
  Adding a code then needs only its line in the enum, and removing the last use of one asks for it to leave the list.
- Q: Does the contract's version change? → A: No, it stays `0.4.0`, as when #71 added `PUBLISH_NOT_RECORDED`: no
  operation, path or field changes, and no rule on versions was found.
- Q: Codes no operation's text names (`REQUIREMENTS_REVISION_CONFLICT`, `CORRUPT_STATE`, `UNAUTHORIZED`,
  `CLIENT_ERROR`)? → A: They go in the enum; the operations' responses are not changed. The issue is about the list,
  the requirements operations are labelled POC with untyped bodies, and the DEVSPEC already names all four.
- Q: `UNAUTHORIZED` next to `UNAUTHENTICATED`? → A: Both are sent: the API's own 401 is `UNAUTHENTICATED`, and
  `UNAUTHORIZED` comes only from another middleware's 401. Which codes the API sends, and when, is out of scope; the
  schema's description says where the two generic codes come from.
- Q: Which living documents change? → A: The DEVSPEC (section 6.2's contract test sentence; 7.2, which lists the
  codes) and the TESTSPEC (sections 1, 31 and 42). The PRD was first left unchanged, since R-41 already asks the API
  to match its contract; the independent review found that R-41 lists what the match covers "(routes, security,
  roles)", so it now names the error codes too (T010). No requirement id changes. The UISPEC is unchanged.

### Analyze (2026-12-16)

Answered by the implementing agent after `/speckit-analyze` across spec, plan, research, contract and tasks.

- Q: FR-004's two failures, one scenario or two? → A: Two scenarios, so a failure says which way the list is wrong;
  both share one Given.
- Q: Is the reverse check (FR-004's second half) covered by a red step, when today's enum has no unsent code? → A: Yes:
  T001 adds a made-up code to the enum, sees the reverse scenario fail naming it, and takes it out again. Nothing of
  that is committed.
- Q: SC-002 asks for red on `develop`'s enum: is that the same run as T001's? → A: Yes, T001 runs the new scenarios
  before the enum change.
- Q: Is every requirement covered by a task? → A: Yes: FR-001 to FR-006 by T001, FR-007 by T002 and T003 (and the
  TESTSPEC's section 42 after the full run, as tasks.md says).
- No CRITICAL or HIGH finding. One LOW finding fixed: the plan guessed "about 600" source files for the search; there
  are 374 non-test `.ts` files under `src/`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A client author can rely on the contract's list of error codes (Priority: P1)

A developer of the web app, or of any other client, reads the `Error` schema to know which codes to handle, and checks
recorded answers against it. Today 19 codes the API really sends are missing, so a recorded answer with one of them
fails the schema, and the web app sets two of them aside in its fixture check.

**Why this priority**: it is the issue's goal; the web app's workaround exists only because of the gap.

**Independent Test**: read the `Error` schema's enum against [contracts/error-codes.md](contracts/error-codes.md).

**Acceptance Scenarios**:

1. **Given** the contract, **When** the `Error` schema's `code` enum is read, **Then** it lists all 44 codes the API
   sends, among them `SCHEMA_FETCH_FAILED` and `CONTENT_INVALID`, and every other code the operations' text names
   (for example `IMPORT_FAILED`, `CONTENT_VERSION_MISSING`).
2. **Given** the enum, **When** a client reads the `code` property, **Then** its description says that `UNAUTHORIZED`
   and `CLIENT_ERROR` come only from errors other middleware raises.
3. **Given** the contract, **When** its `info.version` is read, **Then** it is still `0.4.0`.

---

### User Story 2 - A code can't be left out of the list again (Priority: P1)

A developer adds an error code anywhere in the API, or removes the last use of one; the tests fail until the list
says the same.

**Why this priority**: without it the list drifts again with the next feature, as it did after spec 032.

**Independent Test**: run the contract test; then add a made-up code to the enum and see it fail.

**Acceptance Scenarios**:

1. **Given** the API's source with the tests left out, **When** the contract test runs, **Then** every code it finds
   is in the enum, or the test fails naming each code missing.
2. **Given** the enum, **When** the contract test runs, **Then** every code in it is one the API sends, or the test
   fails naming each code nobody sends.
3. **Given** a code a test helper makes up (in a `__tests__` folder), **When** the check runs, **Then** it is not
   counted.
4. **Given** `develop`'s enum (25 codes), **When** the new check runs, **Then** it fails naming the 19 missing codes.

### Edge Cases

- A code written on the line after its constructor's opening parenthesis (multi-line calls) is found.
- A generic code the error handler picks by status (`UNAUTHORIZED`, `CLIENT_ERROR`, `BAD_REQUEST` for a 400) is found.
- `OAuthError`'s code is a variable: not seen, and OAuth bodies are not envelopes.
- Codes built in MCP tool code (`VALIDATION_ERROR`, `CONFLICT`, `REFERENCED`) are counted; the REST routes send them
  too, so nothing is over-listed today.
- A source file in a nested folder (for example `src/features/library/mcp/`) is read; the old check read one folder's
  top level only.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The `Error` schema's `code` enum in `docs/openapi.yaml` MUST list every code the API sends in the error
  envelope: the 25 it lists and `ACTIVATION_BLOCKED`, `CLIENT_ERROR`, `CONTENT_INVALID`, `CONTENT_NOT_RESOLVED`,
  `CONTENT_VERSION_MISSING`, `CONTENT_VERSION_UNKNOWN`, `CORRUPT_STATE`, `IMPORT_FAILED`, `INVALID_TRANSITION`,
  `REFERENCED`, `REQUIREMENTS_REVISION_CONFLICT`, `SCHEMA_DEFINITION_INVALID`, `SCHEMA_FETCH_FAILED`,
  `SCHEMA_REVISION_CONFLICT`, `SCHEMA_REVISION_UNKNOWN`, `SCHEMA_VERSION_NOT_GREATER`, `SCHEMA_VERSION_TAKEN`,
  `SERVICE_UNAVAILABLE` and `UNAUTHORIZED`.
- **FR-002**: The `code` property MUST say that `UNAUTHORIZED` and `CLIENT_ERROR` come only from errors raised by
  other middleware, and that the contract test checks the list.
- **FR-003**: The contract test MUST find the codes the API sends as the clarifications describe: every `.ts` file
  under `src/`, recursively, outside `__tests__` folders.
- **FR-004**: The contract test MUST fail when a code found is not in the enum, naming it, and when a code in the enum
  is not found, naming it.
- **FR-005**: The revisions-only scenario MUST be replaced: its check is part of the new ones.
- **FR-006**: The contract's `info.version` MUST stay `0.4.0`; no operation, path or other schema changes.
- **FR-007**: The DEVSPEC (6.2, 7.2) and the TESTSPEC (1, 31, 42) MUST describe the result, and the PRD's R-41 MUST
  name the error codes among what the API matches in its contract (added after the independent review); the UISPEC is
  unchanged.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The enum lists exactly the 44 codes the API sends: none missing, none extra.
- **SC-002**: The new scenarios fail on `develop`'s enum, naming the 19 codes, and pass with the change.
- **SC-003**: A made-up code added to the enum fails the reverse scenario, naming it (shown in T001, not committed).
- **SC-004**: The contract test, `data-source.service.feature` and the full `npm run test:coverage` pass, with the 80%
  threshold met.

## Assumptions

- The web app takes the new contract in its own pull request, after this one merges, from this branch's head (merge
  commits keep that commit in `develop`).
- The two generic codes are listed rather than renamed: changing what the error handler sends is out of scope.
- A merged spec folder is not edited; spec 032's scenario is replaced in the test, not in its folder.
- `npm run test:db` does not run `contract.feature` (it is a `npm test` guard), so this change adds no Postgres test.
