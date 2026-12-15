# Quickstart: validating the content copy review nits

1. `npm run typecheck`, `npm run lint`, `npm run test:coverage -- --maxWorkers=2`: the `copy-load`, `copy-verify`,
   `copy-export` and `copy-commands` service scenarios cover the three behaviour changes.
2. `npm run test:db` (CI's `test-db` job): `copy.db.feature`'s end-to-end scenario shows the export's typed-link
   warning and the verify's refusal of an `--api-base` that is not the target's `PUBLIC_API_BASE`.
3. Read `docs/prod-cutover-runbook.md` steps 2 and 4b, "What steps 5b and 6 change" and "Undo" step 4.
