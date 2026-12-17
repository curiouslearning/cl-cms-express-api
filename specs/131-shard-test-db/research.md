# Research: Split the Postgres test job across four runners

## R1. How a shard turns the threshold off

- **Decision**: `npm run test:db -- --shard=<i>/4 --coverageThreshold='{}'` in CI only.
- **Rationale**: checked in the gate container: `jest --config jest.db.config.ts --showConfig
  --coverageThreshold='{}'` gives `"coverageThreshold": {}`, without it the config's 80% global. The config and the
  `test:db` script stay as they are, so a local run is unchanged.
- **Alternatives**: an environment variable read in `jest.db.config.ts` (edits the config local runs use); a second
  Jest config (the `moduleNameMapper`/`transform` duplication already has to be kept in step twice).

## R2. Shard balance

- **Decision**: Jest's built-in `--shard=i/4`.
- **Rationale**: `--listTests` gives 36, 36, 36 and 35 of 143 files. The audit expects about ±15% time imbalance (the
  largest file, `phonics.api`, about 58 s, is small next to a shard of about 5 minutes of tests).
- **Alternatives**: a custom sequencer balancing by recorded durations (more code; revisit only if the first CI runs
  show a slow shard).

## R3. Merging coverage

- **Decision**: `istanbul-lib-coverage` (`createCoverageMap`, `merge`, `getCoverageSummary`), declared as an exact dev
  dependency (3.2.2, the version already installed through Jest) with `@types/istanbul-lib-coverage` 2.0.6.
- **Rationale**: Jest computes its own global threshold from the same summary of the same map, so the merged figures
  are those of one unsharded run (Jest's `coverage-final.json` already has source maps applied, and every shard lists
  every file of `collectCoverageFrom`, tested or not). No new package enters the lock tree.
- **Alternatives**: `nyc merge` + `nyc check-coverage` (a new, large package tree); hand-merging the JSON (reimplements
  the library).

## R4. Keeping the check red when a shard fails

- **Decision**: `test-db` has `needs: [test-db-shard]`, `if: ${{ !cancelled() }}` and a first step that fails unless
  `needs.test-db-shard.result == 'success'` (passed through `env`, not inlined into `run`, for zizmor).
- **Rationale**: a job whose needs failed is skipped by default, and a skipped job counts as passing for a required
  check. `!cancelled()` (rather than `always()`) lets a superseded run stop.
- **Alternatives**: `publish-image` needing the shards directly as well (redundant: it needs `test-db`, which is red
  whenever a shard is not green).

## R5. Moving the reports between jobs

- **Decision**: each shard uploads `coverage/db/coverage-final.json` as artifact `test-db-coverage-<i>`
  (`if-no-files-found: error`, 1 day); `test-db` downloads `pattern: test-db-coverage-*` into `coverage/db-shards/`
  (one folder per artifact), and the merge counts the `coverage-final.json` files found there and requires 4.
- **Rationale**: artifacts are scoped to the run, so no older shard's report can be picked up; the count guards a
  shard that wrote nothing.
- **Alternatives**: the cache action (not scoped to a run).

## R6. Names on GitHub

- **Decision**: job ids `test-db-shard` (name `test-db (shard <i>/4)`) and `test-db` (name `test-db`).
- **Rationale**: the check that decides the Postgres result keeps its name, so the constitution's list, the docs and
  any future required-check rule keep saying `test-db`. Neither branch has protection or a ruleset today (TESTSPEC
  section 5), so nothing has to be changed on GitHub.

## R7. Timing

- **Decision**: state the wait as an estimate (about 8 minutes) and measure it on the first CI run.
- **Rationale**: the audit's arithmetic: tests take about 1,118 s in all; each shard adds about 2 minutes of fixed
  cost (runner, `npm ci`, global setup, ts-jest), so a shard is about 6.5 to 7.5 minutes, the merge about 1 minute,
  and `gates` (about 6.7 minutes) runs alongside. Nothing is pushed from this branch, so no figure can be measured
  here.
