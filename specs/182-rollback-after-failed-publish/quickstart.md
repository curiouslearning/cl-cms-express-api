# Quickstart: check the change

From the worktree, after `npm ci`:

```sh
npx jest --maxWorkers=2 src/features/revisions
```

Expected: the scenarios that name Git Issue #182 pass with every existing one.

On Postgres (a throwaway database, `env.README.md` "Local Postgres"):

```sh
npm run test:db -- src/features/revisions --coverageThreshold='{}'
```

Expected: `revisions.rollback.api.feature` passes, the scenario of a publish that stops part-way included.
