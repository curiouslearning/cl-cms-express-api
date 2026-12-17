# Feature Specification: Split the Postgres test job across four runners (issue #131)

**Feature Branch**: `131-shard-test-db` (from `origin/develop` at `0a5a16f`)

**Created**: 2026-12-17

**Status**: Ready (clarified and analysed by the agent from the issue, the #80 test audit, the code and the living
documents; see Clarifications)

**Input**: GitHub issue #131 in curiouslearning/cl-cms-express-api ("CI: split the Postgres test job across four
runners"): an API pull request gets its result in about 8 minutes, not about 20, with every test still run. From the
#80 audit (`test-db` sets the wait, median 21 minutes; option iii-a).

**Issue**: #131 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: none. This is CI and test tooling (milestone Hardening, not a roadmap stage): no product
requirement (R-01…) changes, so the PRD is unchanged.

**Scope**: this repository's CI workflow (`.github/workflows/ci.yml`), a coverage-merge script, the tests that read
them, and the wording in the constitution, the DEVSPEC and the TESTSPEC that names the `test-db` job. Local
`npm run test:db` is unchanged.

## Clarifications

### Session 2026-12-17 (clarify, answered by the agent from the issue, the audit, the code and the living documents)

- Q: What is the check called after the split, and does anything that waits on `test-db` change? → A: **The job
  that decides the Postgres result keeps the name `test-db`.** The four shards are a separate matrix job
  (`test-db-shard`, shown as `test-db (shard i/4)`); `test-db` needs all four, merges their coverage and applies the
  threshold. `publish-image` keeps `needs: [gates, test-db, ci-scripts, workflows]`, and the constitution's list of
  CI jobs that must be green stays true.
- Q: A job whose `needs` failed is skipped, and a skipped check can read as passing. How does `test-db` stay red when
  a shard fails? → A: **`test-db` always runs (`if: always()`), and its first step fails unless the shard job's
  result is `success`.** So a failed, cancelled or skipped shard makes `test-db` red, and `publish-image` (which needs
  `test-db`) does not run. (First written as "unless the run was cancelled"; the review of pull request #135 found
  that a run cancelled by hand then leaves `test-db` skipped, which reads as passing: T009.)
- Q: How is the threshold turned off for a shard without changing `jest.db.config.ts` or local `npm run test:db`?
  → A: **On the command line in CI only:** each shard runs `npm run test:db -- --shard=<i>/4
  --coverageThreshold='{}'`. Jest's command-line `coverageThreshold` replaces the config's, so the shard still
  writes `coverage/db/coverage-final.json` but checks no threshold. `jest.db.config.ts` and the `test:db` script are
  not edited, so a local run is still one run with the threshold on.
- Q: Where does the merged threshold come from? → A: **From `jest.db.config.ts`**, read by the merge script, so the
  80% figure is written in one place and the merged check cannot drift from the local one.
- Q: What does the merge do when a report is missing? → A: **It fails.** The script is told how many shard reports
  to expect (4) and refuses any other number, so a run where a shard wrote nothing cannot pass on partial coverage.
- Q: Which tool merges the coverage? → A: **`istanbul-lib-coverage`**, the library Jest already uses for its own
  coverage maps (already in the lock file through Jest), declared as an exact dev dependency with its types. No new
  package enters the tree; `nyc` is not added.
- Q: Does each shard really get its own database? → A: **Yes.** Each matrix job has its own `postgres:16.14` service
  container (pinned by the same digest) on its own runner, and the global setup creates and drops its throwaway
  database there, as today.
- Q: Can the timing be proved in this branch? → A: **No.** It can only be measured on GitHub after a push. The
  TESTSPEC states the expected wait as an estimate from the audit (about 8 minutes: shards of about 6.5 to 7.5
  minutes, plus about 1 minute for the merge) and says the figure is to be measured on the first CI run. Locally the
  shard command and the merge are proved in Docker against a throwaway Postgres.

### Session 2026-12-17 (analyze, answered by the agent)

- Q: The constitution names the `test-db` job in Principle V ("CI's `test-db` job runs `npm run test:db` on Postgres
  16"). Is it still true? → A: **Not word for word:** `test-db` now merges the four shards' results. The sentence is
  reworded (CI runs `npm run test:db` on Postgres 16 in four shards, and its `test-db` job merges their coverage and
  applies the threshold). That is a clarification with no change of rule: a PATCH amendment, 1.7.0 → 1.7.1, made as
  the governance section says (Sync Impact Report, version line, stated in the pull request). The Development
  Workflow sentences that list `test-db` among the checks stay true unchanged.
- Q: Coverage: does every requirement have a task? → A: FR-005 and FR-007 in T001 (merge scenarios red, then the
  script; the `package.json` and `jest.db.config.ts` scenario); FR-001 to FR-004 and FR-006 in T002 (workflow
  scenarios red, then the workflow); SC-003 proved locally in T003; FR-008 in T004 to T006. No contradiction with
  the living documents beyond the wording updated in T004 to T006.
- Q: The order: the workflow calls `npm run test:db:merge-coverage`, which T001 adds. → A: T001 before T002, so no
  commit's workflow names a script that does not exist.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A pull request's Postgres result comes in about a quarter of the time (Priority: P1)

A developer opens a pull request into `develop`. The Postgres tests run on four runners at once, each with its own
database, and the result arrives in about 8 minutes instead of about 20.

**Why this priority**: it is the issue's goal; the Postgres job sets the wait for every API pull request.

**Independent Test**: read the workflow: the shard job runs four shards, each with its own Postgres service, each
passing its shard number to Jest. Locally, run two of the shard commands against a throwaway Postgres.

**Acceptance Scenarios**:

1. **Given** the CI workflow, **When** it is read, **Then** the shard job has a matrix of exactly shards 1, 2, 3 and
   4, a Postgres 16 service, and a step that runs `npm run test:db` with `--shard=<i>/4` and the threshold off.
2. **Given** a shard, **When** it finishes, **Then** it keeps its coverage report for the merge job.

### User Story 2 - Every test still runs and the coverage threshold still holds (Priority: P1)

The 80% threshold is global: no shard alone meets it. One job merges the four reports and applies the threshold
from `jest.db.config.ts`; if any shard fails or a report is missing, the Postgres result is red.

**Independent Test**: feed the merge script reports that together meet the threshold (passes) and reports that do
not (fails, naming the metrics below it), and a wrong number of reports (fails).

**Acceptance Scenarios**:

1. **Given** shard reports of the same files, **When** they are merged, **Then** hit counts add up and the totals
   are those of the union.
2. **Given** merged totals at or above the threshold, **When** the merge runs, **Then** it succeeds; **given**
   totals below it, **Then** it fails and names each metric below the threshold.
3. **Given** fewer or more reports than expected, **When** the merge runs, **Then** it fails.
4. **Given** the workflow, **When** it is read, **Then** `test-db` needs the shard job, always runs, fails
   unless every shard succeeded, and runs the merge; `publish-image` still needs `test-db`.

### User Story 3 - Local `npm run test:db` is unchanged (Priority: P2)

A developer runs `npm run test:db` locally as before: one run, threshold on.

**Independent Test**: the `test:db` script and the threshold in `jest.db.config.ts` are what they were.

### Edge Cases

- A shard fails or is cancelled: `test-db` is red, not skipped; `publish-image` does not run.
- A shard writes no report (it crashed before coverage was written): the merge counts fewer than four reports and
  fails.
- The run is cancelled (by hand or by a newer push): `test-db` still runs and is red at its first step, so it is never
  left skipped (T009).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: CI MUST run the Postgres suite as four shards of one matrix job, shard `i` running Jest with
  `--shard=i/4`.
- **FR-002**: Each shard MUST have its own Postgres 16 service container (the pinned `postgres:16.14` digest) and its
  own throwaway database.
- **FR-003**: Each shard MUST run with the coverage threshold off and keep its `coverage-final.json` for the merge.
- **FR-004**: One job, `test-db`, MUST need the shard job, always run (even when the workflow run was cancelled), fail unless the
  shard job succeeded, merge the four reports and apply the threshold from `jest.db.config.ts`.
- **FR-005**: The merge MUST fail when the number of reports differs from the number expected, and when any merged
  total (branches, functions, lines, statements) is below its threshold, naming each one.
- **FR-006**: `publish-image` MUST still depend on `test-db` (with `gates`, `ci-scripts` and `workflows`).
- **FR-007**: Local `npm run test:db` and the threshold in `jest.db.config.ts` MUST be unchanged.
- **FR-008**: The constitution, the DEVSPEC and the TESTSPEC MUST describe the shards and the merge; the TESTSPEC
  MUST give the expected wait as an estimate, to be measured on the first CI run.

### Key Entities

- **Shard report**: one shard's `coverage/db/coverage-final.json` (Istanbul file coverage keyed by file path).
- **Merged report**: the union of the four, written by the merge job and kept as an artifact.

## Success Criteria *(mandatory)*

- **SC-001**: An API pull request's checks finish in about 8 minutes instead of about 20 (estimate from the #80
  audit; measured on the first CI run after the merge).
- **SC-002**: Every test that ran in the single Postgres job runs in exactly one shard (Jest's shard split).
- **SC-003**: The merged coverage figures equal those of one unsharded run, and a merged total below 80% fails the
  Postgres result.
- **SC-004**: A failed shard never lets the image be published.

## Assumptions

- Standard GitHub runners are free for this public repository, so about 8 more runner-minutes per pull request cost
  nothing (audit).
- Neither `develop` nor `main` has branch protection or a ruleset today (TESTSPEC section 5), so no required-check
  name has to change on GitHub. If one is added later, it should require `test-db` (and need not list the shards).
- Jest's `--shard` splits by test path; the audit expects about ±15% imbalance between shards.
