# Quickstart: validating the content copy fixes

1. `npm run typecheck && npm run lint && npm run test:coverage -- --maxWorkers=2`: the `copy-*.service` scenarios cover
   every rule on memory tables and stores.
2. `npm run test:db` (CI's `test-db` job; locally with Docker): `copy.db.feature` fills every moved table on a scratch
   database, runs `copy-export`, `copy-load --apply` and `copy-verify` into a second one and expects `verify: ok`.
3. By hand (a person, the issue's last part): a trial from test into a throwaway database and bucket following
   `docs/prod-cutover-runbook.md`, ending `verify: ok`; only then is the "not cleared" notice removed.
