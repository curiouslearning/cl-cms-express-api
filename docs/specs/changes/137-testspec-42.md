**Spec documents' numbers set at merge (Git Issue #137, branch `137-spec-numbers-at-merge`).** On
`f33c3c3`, before merging `develop`, in the gate container (`node:22-bookworm-slim`, `node_modules` in a volume, `git`
installed) with a throwaway `postgres:16`: fast mode at each commit, then the full gates once: typecheck, lint and
build pass; `test:coverage` (2 workers) 268 of 268 suites, 4971 of 4971 tests (95.78%, 88.29%, 94.46%, 97.25%);
`test:db` (unsharded, in band) 150 of 150 suites, 2776 of 2776 tests (96.89%, 87.87%, 97.02%, 98.4%); `npm run
specs:check` ok (the TESTSPEC fragment is pending, so the counts are left to the stamp). All pass. The commit after
it changes only this document and its fragment.
