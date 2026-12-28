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

- [ ] T003 [US3] `docs/deploy.md` says which line means an entry was lost, what it holds and how to filter for it. No
  code: the line exists since #63 and #118 and its scenarios (`audit-log.service`, `audit-log.publish.api`) stay.

## Phase 3: Living documents (fragments in `docs/specs/changes/`)

- [ ] T004 DEVSPEC: 40, 40.1, 40.2, 35 (out of scope); fragment `171-devspec.md`.
- [ ] T005 PRD: R-54 and its traceability row; fragment `171-prd.md`.
- [ ] T006 TESTSPEC: section 47; fragment `171-testspec.md`.
