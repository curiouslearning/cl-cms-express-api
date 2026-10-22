# Tasks: Reversible migrations and a schema rollback

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/rollback-cli.md](contracts/rollback-cli.md)

One commit per task; typecheck, lint, test:coverage, build and test:db pass before each.

- [X] T001 [US1] Down files for 0000–0013 and the check that every migration has a valid down.
  - **Red first**: `src/shared/db/__tests__/migrations.service.feature` (npm test): the real `drizzle/` passes; on
    scratch folders, a journal tag without a down, an orphan down, a down that drops a table / column, truncates or
    deletes without its guard, `CASCADE`, an unknown directive, an empty reversible down, an irreversible down with SQL
    or without manual steps, each produce a problem naming the tag; `parseDown` returns statements, guards, reason and
    steps.
  - **Add**: `drizzle/down/0000_engines.sql` … `0013_session-profile.sql`; `src/shared/db/migrations.ts`
    (`readJournal`, `parseDown`, `readDown`, `checkMigrations`).

- [X] T002 [US2] [US3] [US5] Plan a rollback (pure) and the exit-coded errors.
  - **Red first**: `src/shared/db/__tests__/rollback.service.feature` (npm test): `--to` a tag rolls back the newer
    applied entries newest first; head already at the target → empty plan; `--to none`; `--steps n`; unknown tag,
    target not applied / newer than the head, `steps` beyond what is applied → exit 2; an applied row the journal does
    not know → exit 6; head computed as tag / `none` / `unknown`.
  - **Add**: `src/shared/db/exit-codes.ts` (`DB_EXIT`, `DbCommandError`, `exitCodeOf`, `outcomeOf`),
    `src/shared/db/rollback-plan.ts` (`planRollback`, `headOf`, `pendingOf`).

- [ ] T003 [US2] [US3] Run a rollback on Postgres; prove up → down → up for every migration.
  - **Red first**: `src/shared/db/__tests__/rollback.db.feature` (test:db): walking the journal, each migration's down
    leaves the catalog snapshot equal to the previous migration's and the second up equal to the first; rolling back
    everything leaves an empty `public` schema and `migrate` then rebuilds the same schema with each migration recorded
    once; rollback `--to` twice changes nothing the second time; a guarded column or table holding data refuses (3) with
    the schema unchanged, and `allowDataLoss` runs it; dry run changes nothing; an irreversible down (scratch folder)
    refuses (4) and prints the steps; a failing down statement leaves every step undone (1); a database migrated by a
    newer folder refuses (6); `migrationStatus` reports head, applied, pending.
  - **Add**: `migrationStatus`, `rollbackMigrations` in `src/shared/db/rollback.ts` (transaction, advisory lock, guard
    queries, tracking-row delete).

- [ ] T004 [US2] [US4] [US5] The `status` and `rollback` db commands, the deployment confirmation and exit codes.
  - **Red first**: `cli.service.feature`: rollback flags parsed (`--to`/`--steps` exactly one, `--steps` a positive
    integer, unknown flag) as usage errors (2); a marked database without `--deployment`, with another name, or an
    unmarked one with `--deployment` refused (5) before the rollback runs (stubbed); matching name passes the options
    through; status formats `head:` / `applied:` / `pending:` / `deployment:`; `exitCodeOf` maps `DbCommandError` codes
    and anything else to 1; an unknown command is a usage error (2). `scripts.db.feature` (Postgres): `status` on an
    empty and a migrated database; `rollback --to` through `runDbCommand`, then `migrate` re-applies; a marked database
    refuses without `--deployment test` and runs with it.
  - **Change**: `src/shared/db/cli.ts` (commands get `args`), `scripts/db.ts` (exit codes, `refused`/`usage` wording),
    `package.json` (`db:rollback`, `db:status`). Verified with the built `node dist/db.js status|rollback` on a scratch
    database.

- [ ] T005 [US6] Document the practice, the runbook and the dev workflow.
  - **Add / change**: `docs/migrations.md` (down format, dev workflow, expand/contract, per-migration table, runbook:
    roll back versus fix forward, backup fallback, the deploy contract), `docs/deploy.md` (link), `README.md` (scripts),
    `CLAUDE.md` (commands; every migration ships with a down and the round-trip test), constitution 1.4.0 (Principle V:
    downs), `specs/015-vm-ready/contracts/vm-stack.md` (pointer to the rollback contract).
