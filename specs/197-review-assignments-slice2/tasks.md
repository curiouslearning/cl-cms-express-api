# Tasks: Review assignments, slice 2

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #62. Scenarios first, seen failing. One commit per task, light mode.

- [X] T001 [US1] A done assignment is not cancelled (FR-001): `review-assignments.repository.*` (outcome `done`), the service,
  `docs/openapi.yaml`. Scenarios in the repository contract, `.service.feature` and `.lock.db.feature`.
- [ ] T002 [US2] The selection takes `changed` (FR-002): validation, the made title, the MCP tool's description,
  `docs/openapi.yaml`, `docs/mcp-tools.md`. Scenarios in `.service.feature` and `.api.feature`.
- [ ] T003 [US2] The item says what changed since its review (FR-003): `.library.ts`, types, `docs/openapi.yaml`. Scenarios in
  `.service.feature` and `.api.feature`.
- [ ] T004 [US3] A half-answered item is not done and can be finished later (FR-004): a scenario in `.service.feature`.
- [ ] T005 [US4] The same answer twice at once adds one entry (FR-005): both repositories, the service. Scenarios in the
  repository contract, `.service.feature` and `.lock.db.feature`.

## Living documents (fragments in `docs/specs/changes/`)

- [ ] T006 PRD R-65; fragment `62-prd.md`.
- [ ] T007 DEVSPEC sections 31 and 44; fragment `62-devspec.md`.
- [ ] T008 TESTSPEC sections 39 and 51; fragment `62-testspec.md`.

The web's tasks are in cl-cms-react-app, `specs/197-review-assignments-slice2`.
