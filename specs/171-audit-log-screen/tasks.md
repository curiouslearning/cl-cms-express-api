# Tasks: Audit log screen for admins (API part)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #171. Each task writes its scenarios first and sees them fail,
then implements. One commit per task (constitution VIII), fast mode.

## Phase 1: The filters

- [ ] T001 [US1] Filter by person: `actor` in the repository filter (mock and Postgres), the query schema and
  `docs/openapi.yaml`. Scenarios: the repository contract; over HTTP one read and the empty `actor` (400).
- [ ] T002 [US2] Kind of record: `audit-log.record-types.ts`, `recordType` in the filter (mock and Postgres), the query
  schema, each entry of the answer and `docs/openapi.yaml`. Scenarios: the coverage feature (every recorded write and
  write tool has one kind), the repository contract, the service's public shape; over HTTP one read and an unknown kind
  (400).

## Phase 2: The error line

- [ ] T003 [US3] A change the store refuses on every try leaves exactly one `audit entry not recorded` line in the real
  log and the change still answers (an API scenario; the behaviour exists since #118); `docs/deploy.md` says how to
  alert on the line.

## Phase 3: Living documents (fragments in `docs/specs/changes/`)

- [ ] T004 DEVSPEC: 40, 40.1, 40.2, 35 (out of scope); fragment `171-devspec.md`.
- [ ] T005 PRD: R-54 and its traceability row; fragment `171-prd.md`.
- [ ] T006 TESTSPEC: section 47; fragment `171-testspec.md`.
