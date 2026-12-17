# Quickstart: prove the shards and the merge locally

In the gate containers (`env.README.md`, "Local Postgres"), with a throwaway `postgres:16` per shard run:

1. Shard `i` (repeat for at least two shards, copying each report aside):

   ```sh
   npm run test:db -- --shard=1/4 --coverageThreshold='{}'
   mkdir -p coverage/db-shards/test-db-coverage-1 && cp coverage/db/coverage-final.json coverage/db-shards/test-db-coverage-1/
   ```

   Expected: the shard's suites pass; no "coverage threshold" failure even though one shard alone is below 80%.

2. Merge:

   ```sh
   npm run test:db:merge-coverage -- coverage/db-shards 4
   ```

   Expected with all four reports: exit 0 and the same four totals as one unsharded `npm run test:db`. With two
   reports and `2` as the count: the totals of those two shards, and exit 1 naming each metric below 80%. With two
   reports and `4`: exit 1 ("expected 4 coverage reports, found 2").

3. Unchanged local run: `npm run test:db` (one run, threshold on).

The wait on GitHub (expected about 8 minutes) is measured on the first CI run of the pull request.
