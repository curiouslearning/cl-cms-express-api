# Tasks: CI is the one full test run; more agents at once

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). This change has no behaviour and no test reads the workflow
wording (spec, Clarifications), so no scenario is added or removed; each task runs the document tests to show its
edits break none.

**Gates**: this branch follows the rules in force before it merges: fast mode at each commit (documents only: lint
and the `env-docs`, `developer-spec.service` and `architecture` tests), then the full gates once at the end of the
branch in the gate containers.

## Format: `[ID] [Story] Description`

---

## Phase 1: Rules

- [X] T001 [US1, US2, US3, US4] `.specify/memory/constitution.md` via `/speckit-constitution`: Principle VI (the
  per-commit gates are Principle VIII's), Principle VIII (fast mode the default; full local mode when a person asks),
  Development Workflow (release step 1 lists the three check results, step 2 names them; the review starts once the
  task commits are in; CI on the pull request is the one full run, red fixed one commit per failure; the migration
  exception), Living Specs (fast mode, machine load); 1.8.0 → 1.10.0 MINOR, Sync Impact Report, version line.
  NON-NEGOTIABLE principles II and III untouched.
- [X] T002 [US1, US2, US3, US4] `CLAUDE.md`: the Workflow bullets that say the same (release, commits, fast mode,
  review, machine load), the `test:db` command line and step 4 of "Adding a feature".
- [X] T003 [US1] `env.README.md` ("Local Postgres": the block is the full local run and when it is used, with the
  previous image's run), `README.md` (the gates sentences), `.specify/templates/tasks-template.md` (the gates line).

## Phase 2: Living documents

- [X] T004 `docs/specs/DEVSPEC.md` 34.1: CI is a branch's one full run; when `test:db` runs locally; v0.35 → v0.36,
  date, change-log line.
- [X] T005 `docs/specs/TESTSPEC.md` sections 40 (independent review row) and 43 (fast mode the default, CI the one
  full run, the migration exception, the release check, full local mode); v0.37 → v0.38, date, change-log line.
- [ ] T006 `docs/specs/TESTSPEC.md` section 42: the full gates once at the end of the branch; change-log line.
