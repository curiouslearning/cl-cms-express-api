# Tasks: Review assignments stay off until the review flow is switched on

**Input**: [spec.md](spec.md). Issue #62. Scenarios first, seen failing. One commit per task, fast mode, in order.

## Phase 1: User Story 1 (P1)

- [X] T001 [US1] The routes (FR-001, FR-004): `src/app.ts` mounts them with `enabled: reviewersEnabled`; each operation in
  `docs/openapi.yaml` says so. Scenarios in the new `review-assignments.switch.api.feature` and in `contract.feature`.
- [X] T002 [US1] The MCP tools (FR-002, FR-005): registered only when on; `docs/mcp-tools.md`. Scenarios in
  `review-assignments.mcp.feature` and `mcp.contract.feature`.
- [ ] T003 [US1] `permissions.canUseReviewAssignments` (FR-003): `src/features/session`, `docs/openapi.yaml`. Scenarios in
  `session.service.feature` and `review-assignments.switch.api.feature`.

## Phase 2: Living documents (fragments in `docs/specs/changes/`)

- [ ] T004 PRD R-65, roles table and section 5; fragment `62-prd.md`.
- [ ] T005 DEVSPEC sections 4, 6.2, 6.4, 9.2, 28.5, 31 and 44, `.env.example`, `env.README.md`; fragment `62-devspec.md`.
- [ ] T006 TESTSPEC sections 1, 7, 27, 31, 39 and 51; fragment `62-testspec.md`.
