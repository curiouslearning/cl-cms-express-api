# Feature Specification: API docs up to date, and a CI boot check

**Feature Branch**: `074-api-docs-boot-check` (from `origin/develop` at `2cc80f2`)

**Created**: 2026-12-11

**Status**: Ready (clarified)

**Input**: Git Issue #74 "API docs and constitution: bring them up to date" (milestone Hardening). Its
"Constitution" part is already done (constitution 1.6.0, PR #79); this spec covers the two parts left: "OpenAPI
preamble and README" and "CI step that boots the built server", plus the issue's note on scripts and routes that no
requirement names.

**Issue**: #74 in curiouslearning/cl-cms-express-api; the folder number matches it

**Requirements touched**: changed R-37 (names the change report), R-44 (names the operator catch-ups), R-45 (CI boots
the built server). No new id.

## Overview

Three documents describe the API differently from the code: the OpenAPI preamble says the health routes and the MCP
server are "not in this version" and omits two rate-limit rules; the README says nothing writes to the public content
store and names one person as the operator of the pack backfill; and the constitution's Principle VI says the built
server must boot and serve `/health`, while no CI step ever starts `dist/server.js`. Four scripts and routes
(`db:seed:ftm`, `register-library`, `backfill-packs`, `GET /api/publishing/changes`) appear in the DEVSPEC's
"Behaviour without a matching requirement" list. This change corrects the documents, adds a CI script that builds and
boots the server and checks its health, and gives each of the four a home in the spec documents.

## Clarifications

### Session 2026-12-11

Answered by the implementing agent from the issue and the specs (no human review stop, per `CLAUDE.md`).

- Q: Which port does the boot check use by default? → A: 5719 (`BOOT_CHECK_PORT`): not 5713 (the standalone API's
  local port) or 5710/5711 (the local stack), so a local run does not collide with a running API.
- Q: How long may the server take to answer before the check fails? → A: 60 seconds in all
  (`BOOT_CHECK_TIMEOUT_SECONDS`), polling every half second; each poll times out after 2 seconds.
- Q: Does the check also call `/health` (the bare path Principle VI names)? → A: No: `/health` and `/health/live`
  are the same handler; the check calls `/health/live` and `/health/ready`, as the issue says.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The built server is proven to boot on every pull request (Priority: P1)

A maintainer opening a pull request into `main` wants CI to fail when the built server cannot start or does not
answer its health checks, not only when the build itself fails.

**Why this priority**: it closes a gap between the constitution (Principle VI) and CI; a broken start-up today is
found only after deploy.

**Independent Test**: run the boot-check script locally: it builds, starts `dist/server.js` with the in-memory data
source, sees `/health/live` and `/health/ready` answer 200, stops the server and exits 0. Scenarios with stub
commands cover the failures.

**Acceptance Scenarios**:

1. **Given** a checkout with dependencies installed, **When** the boot check runs, **Then** it builds once, starts
   `node dist/server.js` with `DATA_SOURCE=mock`, waits until `/health/live` and then `/health/ready` answer 200,
   stops the server with SIGTERM, and succeeds.
2. **Given** a server that exits during start-up, **When** the boot check runs, **Then** it fails at once, saying the
   server exited, and prints the server's output.
3. **Given** a server whose readiness never answers 200, **When** the time limit passes, **Then** it fails naming the
   path and the last status, and stops the server.
4. **Given** a build that fails, **When** the boot check runs, **Then** it fails and never starts the server.
5. **Given** a server that does not exit cleanly on SIGTERM, **When** the boot check stops it, **Then** it fails.
6. **Given** the CI workflow, **When** the `gates` job runs, **Then** it runs the boot check (in place of its plain
   build step, so the build still runs once) and no new job is added.

---

### User Story 2 - The OpenAPI preamble and the README describe the API as it is (Priority: P2)

A developer or client author reading `docs/openapi.yaml` or the README gets the current facts.

**Why this priority**: wrong documentation misleads, but breaks nothing at run time.

**Independent Test**: read the preamble and README sections against `src/app.ts` (rate limits, mounts) and the
DEVSPEC's content store table.

**Acceptance Scenarios**:

1. **Given** the OpenAPI preamble, **When** read, **Then** "Not in this version" no longer lists `/health/live`,
   `/health/ready` or the MCP server, and the rate-limit paragraph names the exemption of `/api/mcp` (and the OAuth
   client calls) from the general limit, the token paste on the authorize page in the strict limit, the OAuth client
   bucket (`RATE_LIMIT_OAUTH_MAX`, 60) and the MCP per-owner limits.
2. **Given** the README, **When** read, **Then** it says uploads (packs and icons) and Publish (the v2 files) write to
   the public content store, its rate-limit line matches the code, and "Backfilling packs" names a role (an operator
   with access to the test VM), not a person.

---

### User Story 3 - Every script and route has a home in the specs (Priority: P3)

A reader of the PRD and DEVSPEC can trace `db:seed:ftm`, `register-library`, `backfill-packs` and
`GET /api/publishing/changes` to a requirement, or read why one needs none.

**Independent Test**: the DEVSPEC "Behaviour without a matching requirement" section and the PRD rows of R-37 and
R-44 name each of the four.

**Acceptance Scenarios**:

1. **Given** the PRD, **When** R-44 is read, **Then** it names the operator catch-ups `register-library` and
   `backfill-packs` (alongside R-10 and R-18, whose data they repair).
2. **Given** the PRD, **When** R-37 is read, **Then** it names the change report since the last old-model publish.
3. **Given** the DEVSPEC, **When** section 36 is read, **Then** it no longer lists the four as unmatched, and says
   that `db:seed:ftm` needs no requirement because it is a local development seeder that refuses any non-local
   database.

### Edge Cases

- The server answers 503 on `/health/ready` while it starts or drains: the check keeps polling until the time limit.
- Nothing listens yet (connection refused): treated like any non-200 answer and polled again.
- A local `.env` (for example `DATA_SOURCE=postgres`) must not change the boot: the check points `ENV_FILE` at a file
  that does not exist and sets its own variables.
- The check must not leave a server running or temporary files behind, whether it passes or fails.
- The port may be taken on a developer machine: the port is a setting (`BOOT_CHECK_PORT`, default 5719).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A script `scripts/ci/boot-check.sh` MUST run `npm run build`, then start `node dist/server.js` with
  `DATA_SOURCE=mock`, `NODE_ENV=production` (as the image does), mock auth explicitly allowed, `MCP_ENABLED=true`, a
  temporary uploads folder, and no `.env` file.
- **FR-002**: It MUST poll `/health/live` and then `/health/ready` on `127.0.0.1:<port>` until each answers 200,
  within a time limit (`BOOT_CHECK_TIMEOUT_SECONDS`, default 60), polling every half second with a 2-second timeout
  per poll; the port is `BOOT_CHECK_PORT` (default 5719).
- **FR-003**: It MUST fail, with the server's output, when the build fails, the server exits early, or a path does not
  answer 200 in time; it MUST then stop the server.
- **FR-004**: After both checks pass it MUST stop the server with SIGTERM and fail unless the server exits with 0.
- **FR-005**: It MUST follow the `scripts/ci/` conventions (bash, `set -euo pipefail`, `lib.sh`, no tracing, no
  temporary files left) and pass `bash -n` and `shellcheck`.
- **FR-006**: The `gates` job in `.github/workflows/ci.yml` MUST run the script in place of its `npm run build` step;
  no job is added and the workflow tests keep passing.
- **FR-007**: The OpenAPI preamble MUST match the code (FR in User Story 2); the API version stays `0.4.0` because no
  operation changes.
- **FR-008**: The README MUST match the code (User Story 2) and name no person.
- **FR-009**: The PRD (R-37, R-44, R-45), DEVSPEC (sections 34.1 and 36, and the content store wording if needed) and
  TESTSPEC (sections 5, 35, 43) MUST describe the result; the UISPEC is unchanged.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Run locally, the boot check exits 0 and the server process is gone afterwards.
- **SC-002**: Every failure scenario of the boot check passes with stub commands, in under 10 seconds each.
- **SC-003**: The workflow scenarios, the CI-script scenarios and the full `npm run test:coverage` pass, with the 80%
  threshold met.
- **SC-004**: None of the four scripts and routes remains in the DEVSPEC's unmatched list without a stated reason.

## Assumptions

- Decided without asking (no human review stop): the script builds itself and replaces the existing build step, so
  CI builds once; minutes are scarce and the issue forbids a new job.
- Decided without asking: the boot uses `NODE_ENV=production` with `ALLOW_MOCK_AUTH=true` and `MCP_ENABLED=true`, the
  way the image runs, so production-only start-up checks are exercised too.
- Decided without asking: `curl` is used for the polls (present on GitHub's Ubuntu runners and on macOS).
- Decided without asking: `db:seed:ftm` gets no requirement id (development data only, refuses non-local databases);
  `register-library` and `backfill-packs` go under R-44 (operations), with R-10 and R-18 for the data they repair;
  `GET /api/publishing/changes` goes under R-37. No new id is needed.
- The GitHub Actions run cannot be exercised here; the script is proven by its scenarios and a local run.
- `npm run test:db` needs Postgres, which is not available on this machine; it is not run.
