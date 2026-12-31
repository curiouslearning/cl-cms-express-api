# Tasks: Remove the old publishing model, part 1

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #45. Scenarios first, seen failing. One commit per task, fast
mode, in order.

- [X] T001 [US1] A scenario in `src/shared/db/__tests__/migrations.service.feature`: the schema code generates no
  migration; seen failing with a table definition taken away (FR-007).
- [X] T002 [US2] `games` on language answers, REST and MCP, with `docs/openapi.yaml` and `docs/mcp-tools.md` (FR-004).
- [X] T003 [US3] Users: `autoAddManifest` neither accepted nor answered; the ports and `reassignAutoAddManifest` go
  (FR-005).
- [X] T004 [US3] Uploads: `autoAddedTo` goes from the answer (FR-006).
- [X] T005 [US1] The `onChange` port goes from `languages`, `engines` and `content-items`, with the scenarios of the
  rebuild it scheduled (FR-003).
- [X] T006 [US1] `/api/publishing` goes, with its service, repository, fixtures and seed; its table definition stays
  (FR-001, FR-002).
- [X] T007 [US1] `/api/manifests` goes, with its service, repository, fixtures, seed and start-up step; its table
  definition stays (FR-001, FR-002). With a Postgres scenario, seen failing before T005: language, engine and content
  item writes and a restart leave both old tables as they were (it was T009, a task of its own; FR-002, FR-008).
- [X] T008 [US1] Promote and demote go from `content-items` (FR-001).
- [X] T010 README, `docs/prod-cutover-runbook.md` and the comments that still name the old flow.
- [X] T011 PRD: R-05, R-35, R-36, R-37. Fragment `45-prd.md`.
- [X] T012 DEVSPEC: sections 1, 3.3, 5.1, 6.2, 6.3, 6.3.1, 8.2, 10, 12, 15, 16, 26, 27, 35, 36. Fragment
  `45-devspec.md`.
- [X] T013 TESTSPEC: sections 25, 26 and the rows that name them. Fragment `45-testspec.md`.

## The review of part 1 (one commit each)

- [X] T014 `docs/openapi.yaml`: the superseded preview no longer says that manifest pins play no part.
- [X] T015 README: a language answers one number of games, not counts per channel.
