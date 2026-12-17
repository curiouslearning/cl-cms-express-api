# Feature Specification: CI is the one full test run; more agents at once (issue #143)

**Feature Branch**: `143-ci-one-full-run` (from `origin/develop` at `1e64688`)

**Created**: 2026-12-18

**Status**: Ready (clarified and analysed by the agent from the issue, the constitution, `CLAUDE.md` and the living
documents; see Clarifications)

**Input**: GitHub issue #143 in curiouslearning/cl-cms-express-api ("Workflow: CI is the one full test run; more
agents at once"): a branch runs the whole suite twice, once locally at the end of the branch (25 to 30 minutes, longer
on a shared machine) and once in CI after the push (about 8 minutes since #131). The local run is dropped: fast mode
becomes the default at every commit, CI on the pull request is the branch's one full run, a migration branch runs
`test:db` locally once, and the full local run moves into the CMS release workflow's check step.

**Issue**: #143 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: none. This is a workflow change (how work is checked), not product behaviour: no
requirement (R-01…) changes, so the PRD and the UISPEC are unchanged.

**Scope**: this repository's process documents only: `CLAUDE.md`, `.specify/memory/constitution.md`,
`env.README.md`, `README.md`, `.specify/templates/tasks-template.md`, and the DEVSPEC and TESTSPEC sections that
describe the gates. No code, test, CI workflow or repository setting changes. The web repository, the CL AI Workflow
board and the feature map follow separately (not this branch).

## Clarifications

### Session 2026-12-18 (clarify, answered by the agent from the issue, the constitution and the living documents)

- Q: Does any principle marked NON-NEGOTIABLE need new wording? → A: **No.** Principle II (types) still requires
  `npm run typecheck` and `npm run lint` to pass, and fast mode runs both at every commit. Principle III (test-first)
  still holds as written: red is observed locally inside the task, and the 80% coverage of `test:coverage` and
  `test:db` is still required, now enforced by CI's `gates` and `test-db` jobs on every pull request. Only Principle
  VI (Green Build Gate), Principle VIII (Atomic, Revertable Task Commits), "Development Workflow & Quality Gates" and
  "Living Specs (SDAD) and Spec Kit" change.
- Q: Which constitution version? → A: **1.10.0, MINOR.** The guidance is materially changed (where the full gates
  run, the release check, machine load); no principle is removed, and Principle VIII keeps its rule that every task
  commit stands on its own and is revertable, as 1.6.0 changed VIII's gate list as a MINOR amendment. 1.9.0 is taken
  by the unmerged #137 branch, so this takes the next number; a merge keeps the higher version.
- Q: What does a commit run? → A: **Fast mode, by default:** typecheck, lint and the tests for the files the commit
  touches, written as `Gates (fast mode): <what was run>` in the body. A commit that changes only documents runs lint
  and the tests that read documents (`env-docs`, `developer-spec.service`, `architecture`).
- Q: When does the branch's full suite run? → A: **In CI on its pull request**, and nowhere else by default
  (`gates`: lint, typecheck, `test:coverage`, build, boot check, image build; `test-db`: the four Postgres shards and
  their merged coverage; `ci-scripts`; `workflows`). A pull request still merges only when they are green. A red
  check is fixed on the branch, one commit per failure, and pushed again.
- Q: What is a "push"? → A: **One push for the reviewed work**; further pushes only fix CI or carry findings from the
  person's review. (The stamp at merge time of #137 is that issue's; this branch does not describe it.)
- Q: What counts as "adds or changes a migration"? → A: **Any change under `drizzle/`** (a generated migration, its
  snapshot or journal, or its down in `drizzle/down/`). Such a branch runs `npm run test:db` locally once before its
  push, after the review's last fix, because `test:db` round-trips every migration (up → down → up).
- Q: What does the release's check step run? → A: **Three things**, and the release pull request lists their
  results: (1) CI on the release pull request (the four checks); (2) one full local run of `develop` in Docker
  (`test:coverage`, then `test:db`), started when the release pull request opens; (3) when the release carries a
  migration, the up → down → up round trip (in that `test:db` run) and the previous image's tests on the new schema:
  the previous release's tree (`main` before the merge) with `develop`'s `drizzle/` folder copied in, `npm run
  test:db`. The person decides yes or no with the three in front of them.
- Q: The issue asks for a place for the three results in the release pull request template. Does the repository have
  one? → A: **No** (`.github/` holds no pull request template). The place is where the release pull request's
  content is already described: step 1 of the CMS release workflow in the constitution and `CLAUDE.md` now says the
  description lists the `Closes #n` lines and the three check results. No template is added here.
- Q: What is a heavy job? → A: **A full local suite run**: `test:coverage` with `test:db` (full local mode, the
  release check), or `test:db` alone for a migration branch. At most two run at once; up to five agents run at once.
  Each agent still runs one test, typecheck, lint or build process at a time, in the foreground, Jest at two workers.
  Documents-only work (lint and the document tests) never waits for a heavy-job slot.
- Q: When is full local mode used? → A: **When a person asks for it** (for example when CI is down): the full gates
  run locally at every commit, as before this change.
- Q: The independent review used to start "once the branch's full gates pass". What now? → A: **Once the branch's
  task commits are in**, each green in fast mode; the reviewer reviews the branch locally before it is pushed and
  runs the fast checks for what it reads; the full run is CI after the push.
- Q: Which rules does this branch follow? → A: **The current ones** (before this change merges): fast mode at each
  commit and the full gates once at the end of the branch, in Docker.
- Q: Tests: does any test read the workflow wording? → A: **No.** `env-docs` reads `env.README.md` (its variables,
  the `postgres:16` and `node:22-bookworm-slim` images, local-only ports), `developer-spec.service` the developer
  documents, `architecture` the feature folders. None reads `CLAUDE.md`, the constitution or the gate wording, so
  no test is added or removed (0 and 0) and the TESTSPEC counts are unchanged. The document tests are run at each
  commit to show the edits break none of them.

### Session 2026-12-18 (analyze, answered by the agent)

- Q: `README.md` and the tasks template also say the four gates pass "before each commit". Are they in scope? →
  A: **Yes**, one sentence each, so no document contradicts the constitution (FR-009).
- Q: DEVSPEC 34.1 says "Local `npm run test:db` is unchanged: one run with the threshold on". Still true? → A:
  **Yes** (the command is unchanged); a sentence is added saying when it runs locally (a migration branch, the release
  check, full local mode) and that CI is a branch's one full run.
- Q: Coverage: does every requirement have a task? → A: FR-001 to FR-008 in T001 (constitution) and T002
  (`CLAUDE.md`); FR-009 in T003 (`env.README.md`, `README.md`, tasks template); FR-010 in T004 (DEVSPEC) and T005
  (TESTSPEC). No contradiction left with the living documents.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A branch goes from first commit to green CI with no local full run (Priority: P1)

An agent builds an issue. Each commit runs fast mode. Once the review's findings are fixed, the branch is pushed and
its pull request opened; CI runs the full suite. A red check is fixed on the branch and pushed again.

**Why this priority**: it is the issue's goal: the local full run (25 to 30 minutes, and the queue behind it) is the
cost being removed.

**Independent Test**: read the constitution and `CLAUDE.md`: they name fast mode as the default, CI as the one full
run, and no end-of-branch full local run.

**Acceptance Scenarios**:

1. **Given** a task commit that changes code, **When** it is made, **Then** typecheck, lint and the tests for the
   touched files have passed and the body carries `Gates (fast mode): …`.
2. **Given** a documents-only commit, **When** it is made, **Then** lint and the document tests have passed.
3. **Given** a branch whose review is done, **When** it is pushed, **Then** no full local run is required first,
   and CI on the pull request is its full run.
4. **Given** a red CI check, **When** it is fixed, **Then** the fix is one commit per failure on the branch, pushed
   again.

### User Story 2 - A migration is still tested locally before the push (Priority: P1)

A branch that adds or changes a migration runs `npm run test:db` locally once before its push.

**Why this priority**: a broken migration is the costliest failure to find late.

**Independent Test**: the constitution and `CLAUDE.md` name the exception.

**Acceptance Scenarios**:

1. **Given** a branch with a change under `drizzle/`, **When** it is about to be pushed, **Then** `npm run test:db`
   has passed locally once, after the review's last fix.

### User Story 3 - The release check runs everything once (Priority: P1)

When a release pull request opens, CI runs on it, one full local run of `develop` runs in Docker, and for a
migration the round trip and the previous image's tests on the new schema run; the release pull request lists the
three results and the person decides with them.

**Why this priority**: the full local run is moved, not lost.

**Independent Test**: step 2 of the CMS release workflow in the constitution and `CLAUDE.md` names the three checks,
and step 1 says the description lists them.

**Acceptance Scenarios**:

1. **Given** a release pull request, **When** it opens, **Then** CI runs and one full local run of `develop` starts.
2. **Given** a release that carries a migration, **When** it is checked, **Then** the round trip and the previous
   image's tests on the new schema are run and named in the pull request.

### User Story 4 - More agents, bounded heavy jobs (Priority: P2)

Up to five agents work at once; at most two heavy jobs (full local suites) run at once; documents-only work never
waits.

**Independent Test**: the machine-load rule in the constitution and `CLAUDE.md` says so.

**Acceptance Scenarios**:

1. **Given** two heavy jobs running, **When** a third agent wants a full local run, **Then** it waits.
2. **Given** two heavy jobs running, **When** an agent commits documents only, **Then** it does not wait.

### Edge Cases

- CI is down: a person may ask for full local mode; the full gates then run locally at every commit.
- A failure only a developer machine shows: caught by the release check's full local run before the person's yes.
- A release with no migration: the third check is "none" in the release pull request.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Fast mode MUST be the default at every commit (typecheck, lint, tests for the touched files; documents
  only: lint and the document tests), recorded in the commit body.
- **FR-002**: The end-of-branch full local run MUST be dropped; CI on the pull request MUST be the branch's one full
  run, and a pull request MUST still merge only when its checks are green.
- **FR-003**: A red CI run MUST be fixed on the branch, one commit per failure, and pushed again.
- **FR-004**: A branch that adds or changes a migration MUST run `npm run test:db` locally once before its push.
- **FR-005**: The CMS release workflow's check step MUST name CI on the release pull request, one full local run of
  `develop` in Docker, and, for a release with a migration, the round trip and the previous image's tests on the new
  schema; the release pull request MUST list the three results.
- **FR-006**: Full local mode MUST stay available when a person asks for it.
- **FR-007**: Machine load MUST allow up to five agents, at most two heavy jobs at once, and documents-only work
  MUST never wait for a heavy-job slot.
- **FR-008**: No principle marked NON-NEGOTIABLE may be reworded without a person's approval; the constitution's
  version MUST be bumped with a Sync Impact Report.
- **FR-009**: `env.README.md`, `README.md` and the tasks template MUST say the same as the constitution where they
  describe when the gates run.
- **FR-010**: The DEVSPEC and TESTSPEC sections that describe the gates MUST be updated, each with its Status, Last
  updated and one change-log line.

### Key Entities

- **Heavy job**: a full local suite run (`test:coverage` with `test:db`, or `test:db` alone).
- **Release check**: the three results listed on a release pull request.

## Success Criteria *(mandatory)*

- **SC-001**: A branch needs no local full run before its push (unless it carries a migration): saves the 25 to 30
  minutes per branch the issue measured.
- **SC-002**: Every rule document in this repository says the same thing about where the full run happens (0
  contradictions between the constitution, `CLAUDE.md`, `README.md`, `env.README.md`, the tasks template, the DEVSPEC
  and the TESTSPEC).
- **SC-003**: The document tests (`env-docs`, `developer-spec.service`, `architecture`) and the full gates pass on
  this branch.

## Assumptions

- CI's four checks (`gates`, `test-db`, `ci-scripts`, `workflows`) run the whole suite, as DEVSPEC 34.1 describes.
- The web repository, the CL AI Workflow board and the feature map are updated outside this branch.
- `npm run test:db` migrates its throwaway database from the checkout's `drizzle/` folder, so the previous release's
  tree with `develop`'s `drizzle/` runs the previous tests on the new schema.
