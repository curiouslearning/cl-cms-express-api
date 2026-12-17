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
- [X] T006 `docs/specs/TESTSPEC.md` section 42: the full gates once at the end of the branch; change-log line.

## Review fixes (independent review of the branch, before its push)

- [X] T007 Principle VI: `npm test` and the build pass on the head of every pull request merged into `develop` or
  `main`, enforced by CI (was "every commit merged to the main branch"). VI is not NON-NEGOTIABLE.
- [X] T008 Define "the tests for the files the commit touches": `npx jest --findRelatedTests <changed files>`; a
  change to `*.postgres.ts` or `src/shared/db/` also runs its `*.db.steps.ts` with
  `npm run test:db -- <paths> --coverageThreshold='{}'` (checked: without the flag a subset fails the global 80%
  threshold).
- [X] T009 The local Postgres run is triggered by a change under `drizzle/` or to any `*.schema.ts`.
- [X] T010 Red CI twice: when the same check is red after two fix pushes, or the failure is flaky or in the
  infrastructure, stop and tell the person.
- [X] T011 Heavy jobs are counted as running `cl-cms-gates-pg-*` containers (`docker ps --format '{{.Names}}'`);
  wait while two are up.
- [X] T012 TESTSPEC 43: a change with no feature folder follows the same rules (fast mode; documents only as above).
- [X] T013 `test:db` runs in band: no worker flag (next to the Jest two-workers example).
- [X] T014 The review starts once the branch's commits, living-document updates included, are in.
- [X] T015 The session that opened the release pull request runs the full local run and the migration checks and
  writes the three results in its description.
- [X] T016 "Pushed once": further pushes only fix CI or carry a person's review findings.
- [X] T017 The full gates list includes `npm run build` everywhere it is listed.
- [X] T018 A documents-only commit that changes `docs/openapi.yaml` also runs the contract test. With it, one change-log line
  each in the DEVSPEC and the TESTSPEC for the review fixes.
- [X] T019 Finding 2 corrected: `--findRelatedTests` ran all 4933 tests for one service file (every API steps file
  imports the whole app), which defeats fast mode. The touched files' tests are each touched file's own folder
  (`npx jest <folder>` for every `src/features/<name>`, that area's tests for `src/shared/<area>`, `scripts/`,
  `test/`), never `--findRelatedTests`; the Postgres sentence stays. In `CLAUDE.md`, the constitution and TESTSPEC 43,
  with the TESTSPEC change-log line adjusted.
