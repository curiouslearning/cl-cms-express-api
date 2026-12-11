# Quickstart: Copy content from test to prod

## Prove it on this machine (mocks only)

```bash
npx jest src/shared/db/__tests__/copy     # plan, export, load, verify, commands on memory tables and stores
npm run typecheck && npm run lint
```

Expected: every copy scenario passes; nothing connects to a database or a bucket.

## Prove the Postgres port (CI, or a machine with the throwaway Postgres of `env.README.md`)

```bash
npm run test:db -- src/shared/db/__tests__/copy.db.steps.ts
```

Expected: rows round-trip between two schemas with ids, timestamps, json and `seq` intact, and the counters continue.

## Trial run (a person; not part of this change)

1. Export from test into a folder: `node dist/db.js copy-export --out /tmp/bundle`.
2. Create a throwaway database, `db:migrate` it with the same image, point a local store folder at it.
3. `copy-load --bundle /tmp/bundle` (dry run), then `--apply`.
4. `copy-verify --bundle /tmp/bundle` → `verify: ok`.

The full procedure is in `docs/content-copy.md` and `docs/prod-cutover-runbook.md`.
