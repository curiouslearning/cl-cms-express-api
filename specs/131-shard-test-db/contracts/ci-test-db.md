# Contract: the Postgres jobs in `.github/workflows/ci.yml`

| Job id | Check name | Needs | Runs when | Does |
|---|---|---|---|---|
| `test-db-shard` | `test-db (shard 1/4)` … `test-db (shard 4/4)` | none | every run (pull request into `main`/`develop`, push to `main`) | matrix `shard: [1, 2, 3, 4]`; service `postgres:16.14` (same digest as before); `npm ci`; `npm run test:db -- --shard="$SHARD/4" --coverageThreshold='{}'`; upload `coverage/db/coverage-final.json` as `test-db-coverage-<i>` |
| `test-db` | `test-db` | `test-db-shard` | unless the run was cancelled | fail unless `needs.test-db-shard.result` is `success`; `npm ci`; download `test-db-coverage-*` into `coverage/db-shards/`; `npm run test:db:merge-coverage -- coverage/db-shards 4`; upload the merged report as `test-db-coverage` |
| `publish-image` | `publish-image` | `gates`, `test-db`, `ci-scripts`, `workflows` (unchanged) | push to `main` only (unchanged) | unchanged |

## `npm run test:db:merge-coverage -- <dir> <expected>`

- Finds every `coverage-final.json` under `<dir>`; fails (exit 1) unless there are exactly `<expected>`.
- Merges them, writes `<dir>/merged/coverage-final.json`, prints the four totals (branches, functions, lines,
  statements, in %).
- Fails (exit 1) when a total is below `jest.db.config.ts`'s `coverageThreshold.global`, naming each one; else exit 0.
