---

description: "Tasks for API docs up to date, and a CI boot check (Git Issue #74)"
---

# Tasks: API docs up to date, and a CI boot check (Git Issue #74)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/boot-check.md](contracts/boot-check.md), [quickstart.md](quickstart.md)

**Prerequisites**: plan.md, spec.md

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; scenarios are run and seen to fail (red) before the code, and committed with it.

**Gates**: fast mode (the user asked for it): each commit runs `npm run typecheck`, `npm run lint` and the tests for
the files it touches, and its body carries `Gates (fast mode): <what was run>`. At the end the full `typecheck`,
`lint` and `test:coverage` run; `test:db` cannot run here (no Postgres) and is reported as not run.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US3)

## Commits (constitution Principle VIII)

- One task = exactly one commit: the task's code, its tests, and its `[X]` in this file.
- Subject: `<type>(api-docs-boot-check): <TaskID> <imperative summary>`; body line
  `Spec: specs/074-api-docs-boot-check/tasks.md#<TaskID>`.
- Spec artifacts are committed as `docs(api-docs-boot-check): ...` before the first task commit.

## Living documents

- `PRD.md` (T005), `DEVSPEC.md` (T006), `TESTSPEC.md` (T007): one task and one commit each. `UISPEC.md` unchanged.

## Phase 1: Setup

None: no new dependency or folder.

## Phase 2: Foundational

None.

## Phase 3: User Story 1 - The built server is proven to boot (Priority: P1) MVP

**Goal**: CI fails when the built server does not boot or answer its health checks.

**Independent Test**: `npx jest src/shared/runtime/__tests__/boot-check.service.steps.ts`, then
`bash scripts/ci/boot-check.sh` locally exits 0.

- [X] T001 [US1] Write `src/shared/runtime/__tests__/boot-check.service.feature` and
  `boot-check.service.steps.ts` (stub `npm`, `node`, `curl`; scenarios from the spec's acceptance scenarios 1 to 5 and
  the contract's outcomes: success, early exit, readiness timeout, build failure, unclean shutdown, server waits to
  answer, invalid settings), see them fail, then add `scripts/ci/boot-check.sh` per
  [contracts/boot-check.md](contracts/boot-check.md) and research R2 and R3; run it locally.
- [X] T002 [US1] Add a scenario to `src/shared/runtime/__tests__/workflows.service.feature` (the `gates` job runs
  `bash scripts/ci/boot-check.sh` and no longer has a separate `npm run build` step), see it fail, then replace the
  build step in `.github/workflows/ci.yml` and update the header comment of the `gates` job.

## Phase 4: User Story 2 - Preamble and README match the code (Priority: P2)

**Goal**: the OpenAPI preamble and the README tell the current facts.

**Independent Test**: read them against `src/app.ts`; `npm test` (the contract test) still passes.

- [X] T003 [P] [US2] Rewrite the "Rate limits" and "Not in this version" paragraphs of the `info.description` in
  `docs/openapi.yaml` (research R6); nothing below `info.description` changes; version stays `0.4.0`.
- [X] T004 [P] [US2] In `README.md`: the Operations "Rate limits" bullet (OAuth client bucket, MCP exemption and
  per-owner limits), the Operations "CI/CD" bullet (the boot check), "Public content" (uploads and Publish write to
  it), and "Backfilling packs" (an operator with access to the test VM, not a person).

## Phase 5: User Story 3 - Every script and route has a home (Priority: P3), and the living documents

**Goal**: the specs trace the four scripts and routes and describe the boot check.

- [X] T005 [US3] `docs/specs/PRD.md`: R-37 names the change report, R-44 names `register-library` and
  `backfill-packs`, R-45 says CI boots the built server; traceability rows; Status, Last updated, change-log line.
- [X] T006 [US3] `docs/specs/DEVSPEC.md`: section 34.1 (`gates` runs the boot check), section 36 (each of the four
  has its home, `db:seed:ftm` needs none and why); Status, Last updated, trace targets, change-log line.
- [X] T007 [US3] `docs/specs/TESTSPEC.md`: section 5 (CI jobs), section 35 (the new feature file and the workflow
  scenario, counts), section 43 (the boot now runs in CI); Status, Last updated, trace targets, change-log line.

## Phase 6: QA findings (independent review, 2026-12-11)

- [X] T008 [US1] `scripts/ci/boot-check.sh`: the deadline is "at least N seconds" (bash `SECONDS` counts whole
  seconds, so `SECONDS < start + N` could end after a few milliseconds and the readiness scenario could fail at
  random); refuse a port above 65535; run from the repository root wherever it is started. Scenarios in
  `boot-check.service.feature`: the readiness scenario uses a 2-second limit, a port above 65535 is refused.
- [X] T009 [US2] Wording: `docs/openapi.yaml` and `README.md` say refused `/api/mcp` credentials still count per IP.
- [X] T010 [US3] `docs/specs/DEVSPEC.md` 34.1: the server is polled at `127.0.0.1` (it listens on every interface),
  from the repository root, port at most 65535, and the timeout is at least N seconds.
- [ ] T011 [US3] `docs/specs/TESTSPEC.md` 35: counts the T008 scenario (9 in the file, 58 in the folder); the
  change-log line names 9 scenarios.

## Dependencies

- T001 before T002 (the workflow runs the script). T003 and T004 are independent of each other and of US1.
- T005 to T007 after T001 to T004 (they describe the result).

## Parallel opportunities

- T003 and T004 touch different files.

## Implementation strategy

MVP is User Story 1 (T001, T002). Then the documents (T003, T004), then the living documents (T005 to T007).
