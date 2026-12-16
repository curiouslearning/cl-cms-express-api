# Research: The contract lists every error code the API sends

Read from the code at `9d981a3` (`develop`), 2026-12-16. Nothing was run for this research beyond a search of the
source with the patterns of R2.

## R1. Which codes the API sends

- **Decision**: 44 codes, listed in [contracts/error-codes.md](contracts/error-codes.md); 19 are not in the enum.
- **How found**: every error the API answers goes through `errorHandler` (`src/shared/http/error-handler.ts`), which
  sends an `AppError`'s own code, or builds one itself (`MALFORMED_JSON`, `MALFORMED_BODY`, `BAD_REQUEST`,
  `VALIDATION_ERROR`, `INTERNAL_ERROR`, and by status `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`,
  `TOO_MANY_REQUESTS` or `CLIENT_ERROR`). `AppError` codes are given as the first string of `super(...)` in its
  subclasses (`src/shared/http/errors.ts`, `revisions.errors.ts`, `state-machine.error.ts`,
  `library.tool-support.ts`), of `new AppError(...)`, or of `CodedConflictError(...)` and
  `UnprocessableEntityError(...)` in the services. No route builds an error body by hand; the only hand-built one is
  MCP's JSON-RPC transport error (`mcp.http.ts`), which is not the envelope.
- **Where the 19 come from**: the apps feature (`apps.service.ts`, `apps.schema-versions.service.ts`: 12 codes), the
  requirements feature (`REQUIREMENTS_REVISION_CONFLICT`), the shared errors (`REFERENCED`, `SERVICE_UNAVAILABLE`), the
  state machine (`INVALID_TRANSITION`, `CORRUPT_STATE`) and the error handler's generic codes (`UNAUTHORIZED`,
  `CLIENT_ERROR`).
- **Left out on purpose**: `OAuthError` (RFC 6749 body), `TOOL_ERROR_CODES` (MCP answers), `RevisionWarning.code`,
  `RevisionListItem.error.code` (a stored revision's code, free text, for example `PUBLISH_TIMED_OUT`).

## R2. How the check finds the codes

- **Decision**: a recursive read of `src/`, skipping `__tests__` folders; in each `.ts` file, a code is a
  `'SCREAMING_CASE'` string that is the first argument of `super(`, `AppError(`, `CodedConflictError(`,
  `UnprocessableEntityError(` or `envelope(`, after an optional three-digit status, with any white space (line breaks
  included) between; in `src/shared/http/error-handler.ts`, every `'SCREAMING_CASE'` string.
- **Rationale**: it extends the old check's pattern (which already spanned lines) to the two shapes it missed
  (`new AppError(...)`, used in MCP tool code, and the handler's own codes) and to every folder. Every test file under
  `src/` is in a `__tests__` folder (checked: no `.steps.ts`, `.spec.ts`, `.contract.ts` or `.feature` file outside
  one), so skipping those folders leaves out the made-up codes of test helpers (`SECRET_CAUSE`, `SOME_CONFLICT`).
- **Alternatives considered**:
  - *Export `CLIENT_ERROR_CODES` and read it in the test*: changes runtime code for a test's sake; the handler's
    literals are few and all codes.
  - *Leave out the MCP folders*: their codes are mapped to tool codes, but the ones built there today are REST codes
    too; leaving them in can only over-count, never miss.
  - *Pin the exact list in the scenario, as the old one did*: 44 codes written twice (feature and enum). The reverse
    check (R3) gives the same protection against an empty search with one list.

## R3. Both ways

- **Decision**: two scenarios: codes sent ⊆ enum, and enum ⊆ codes sent.
- **Rationale**: the issue's goal is that the list names every code sent; the reverse keeps the list from naming codes
  nobody sends and stops the check from passing on an empty search. Today's enum has no unsent code, so both hold
  after the 19 are added.
- **Alternatives considered**: one scenario with two Thens: a failure would not say which way the list is wrong as
  plainly.

## R4. Version, descriptions, documents

- **Version**: stays `0.4.0`. #71 added `PUBLISH_NOT_RECORDED` without raising it, and no rule was found in the
  constitution, `CLAUDE.md` or the DEVSPEC that ties the version to the enum. The web app's `CONTRACT_VERSION` stays.
- **Descriptions**: the `code` property gets one; operation responses are not changed (out of scope).
- **DEVSPEC**: 6.2 says what the contract test compares (routes, security, `x-roles`); it gains the error codes. 7.2
  lists the codes by status with "feature codes" for the rest; it gains a line that the enum lists every code there
  and every feature code, and its sentence on other middleware's 4xx names each generic code by status. Its other
  sections already name the 19 codes.
- **TESTSPEC**: section 31's row (10 → 11 scenarios, 1 outline) and paragraph; section 1's scenario lines (2967 →
  2968); section 42 after the full run. Section 39's R-41 row already names `contract.feature`.
- **PRD**: first left unchanged, as R-41 asks the API to match its contract already; after the independent review,
  R-41's list of what the contract match covers names the error codes (T010).

## R5. Tests added and removed

- Removed: 1 scenario ("Every error code the revisions feature answers is in the Error schema's code enum (spec
  032)"), with its step "the error codes thrown in … should be …".
- Added: 2 scenarios. `npm test` counts one more test; `npm run test:db` does not run `contract.feature`.
