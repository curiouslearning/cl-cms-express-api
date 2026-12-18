# Tasks: Split the Postgres test job across four runners

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [contracts/ci-test-db.md](contracts/ci-test-db.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for this work). Before each commit: `npm run typecheck`, `npm run lint` and the tests of
the files the commit touches; a documents-only commit runs lint and the `env-docs`, `developer-spec.service` and
`architecture` tests. The full gates (`typecheck`, `lint`, `test:coverage`, build, `test:db`) run once at the end of
the branch, in the gate containers.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US2, US3] The coverage merge. `scripts/coverage-merge.ts` (find the `coverage-final.json` files under a
  folder, refuse a count other than the one expected, merge them with `istanbul-lib-coverage`, compare the four totals
  with a threshold and name each one below it), `scripts/merge-db-coverage.ts` (entry: reads the threshold from
  `jest.db.config.ts`, writes `<dir>/merged/coverage-final.json`, prints the totals, exit 1 on a failure),
  `package.json` (`test:db:merge-coverage`; `istanbul-lib-coverage` 3.2.2 and `@types/istanbul-lib-coverage` 2.0.6,
  exact, dev) and `package-lock.json`. Scenarios first in
  `src/shared/runtime/__tests__/coverage-merge.service.feature` (`coverage-merge.service.steps.ts`): two shard reports
  of the same file add up; totals at the threshold pass; totals below it fail naming each metric; a wrong report
  count fails; the merge uses `jest.db.config.ts`'s threshold; local `npm run test:db` is unchanged (the script and
  the 80% threshold).
- [X] T002 [US1, US2] The workflow. `.github/workflows/ci.yml`: `test-db-shard` (matrix 1 to 4, own `postgres:16.14`
  service, `npm run test:db -- --shard="$SHARD/4" --coverageThreshold='{}'`, uploads `test-db-coverage-<i>`) and
  `test-db` (needs the shards, unless cancelled, fails unless they succeeded, downloads the reports, runs
  `npm run test:db:merge-coverage -- coverage/db-shards 4`, keeps the merged report); the header comment. Scenarios
  first in `src/shared/runtime/__tests__/workflows.service.feature` (steps in `workflows.service.steps.ts`): the shard
  matrix is exactly 1 to 4 with its own Postgres service and passes its shard with the threshold off and keeps its
  report; `test-db` needs `test-db-shard`, runs unless cancelled, fails unless every shard succeeded and runs the
  merge for 4 reports; `publish-image` still needs `test-db` (existing scenario).

## Phase 2: Local proof (no commit of its own)

- [X] T003 In the gate containers, run at least two shards against a throwaway Postgres each and the merge (pass with
  all reports and the right count; fail on a wrong count; fail below the threshold); record the figures in T006.
  Done for all four shards (528, 865, 727 and 559 tests: 2679, as one run; all four merged: 96.92%, 87.71%, 96.98%,
  98.42%, exit 0; shards 1 and 3 alone: exit 1 naming branches and functions; a wrong count: exit 1). Its finding is
  T008.
- [X] T008 [US2] Finding of T003: running the merge a second time on the same folder counted the merged report the
  first run wrote (`<dir>/merged/coverage-final.json`) as a shard ("expected 4 coverage reports, found 3").
  `scripts/coverage-merge.ts` leaves the `merged` folder out (`MERGED_FOLDER`, also used by the entry). Scenario first
  in `coverage-merge.service.feature`: the merged report an earlier merge left in the folder is not counted.

## Phase 3: Living documents

- [X] T004 `.specify/memory/constitution.md`: Principle V's sentence on CI's `test-db` job (four shards, `test-db`
  merges and applies the threshold); PATCH 1.7.0 → 1.7.1, Sync Impact Report, version line.
- [X] T005 `docs/specs/DEVSPEC.md` (v0.30): the CI section's `test-db` row becomes the shard job and the merge job;
  version, date, change-log line.
- [X] T006 `docs/specs/TESTSPEC.md` (v0.32): sections 1, 5 and 6 (the jobs, the per-shard threshold off and the merged
  threshold), the gates section, the expected wait as an estimate to be measured on the first CI run, T003's local
  proof, the scenario counts; version, date, change-log line.
- [X] T007 `docs/specs/TESTSPEC.md`: the full gates at the end of the branch (after merging `develop` if it moved).

## Review fixes (independent review of pull request #135)

- [X] T009 [US2] `test-db` was `if: ${{ !cancelled() }}`: a run cancelled by hand left it skipped, and a skipped
  required check reads as passing. `.github/workflows/ci.yml`: `if: ${{ always() }}` (its first step already fails
  unless every shard succeeded); `spec.md` (the clarification, acceptance 4, the edge case, FR-004). Scenario first in
  `workflows.service.feature`: `test-db` always runs, even when the run was cancelled.
- [X] T010 [US2] The shards kept their coverage reports for one day, so re-running only `test-db` a day later found
  fewer than four and failed. `.github/workflows/ci.yml`: `retention-days: 3`, with a comment that a later re-run
  needs "Re-run all jobs". Scenario first in `workflows.service.feature`: the shard job keeps its artifacts 3 days.
- [X] T011 [US2] `scripts/merge-db-coverage.ts` (the entry CI runs) had no tests. Scenarios in
  `coverage-merge.service.feature` run it as the npm script does (tsx): a missing, fractional, non-numeric or zero
  count exits 1 with the usage line; 3 reports of 4 exit 1 ("expected 4 coverage reports, found 3"); neither writes
  `merged/`; a passing merge exits 0, prints the totals and writes `merged/coverage-final.json`. The entry already
  behaved so, so they pass at once; a mutation of its count check (`expected < 0`) makes two of them fail.
- [X] T012 [US2] A file one shard never loaded: Jest's `collectCoverageFrom` reports it in that shard at all zeros.
  Scenario in `coverage-merge.service.feature`: one shard reports `src/a.ts` at all zeros, another covers it fully,
  and the merge counts it covered (100%). The merge already adds the counts, so it passes at once.
- [X] T013 Docs after the review: `docs/specs/DEVSPEC.md` 34.1 (`test-db` always runs; reports kept 3 days) and
  `docs/specs/TESTSPEC.md` sections 5 and 35 (the same, `coverage-merge.service.feature` 11 and section 74) and
  section 1 (3144 scenario lines, 439 outlines); both cite the merged tree's versions (PRD v0.20, DEVSPEC v0.30,
  TESTSPEC v0.32) and say in the Status line and change log why v0.30 and v0.32 follow v0.28 and v0.30 (v0.29 and
  v0.31 are pull request #134's); the TESTSPEC introduction names section 4; a change-log line in each.
- [X] T014 `docs/specs/TESTSPEC.md` section 42: the full gates after the review fixes, on `5b1f860`; change-log line.
