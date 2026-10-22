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

- [X] T003 [US2] [US3] Run a rollback on Postgres; prove up → down → up for every migration.
  - **Red first**: `src/shared/db/__tests__/rollback.db.feature` (test:db): walking the journal, each migration's down
    leaves the catalog snapshot equal to the previous migration's and the second up equal to the first; rolling back
    everything leaves an empty `public` schema and `migrate` then rebuilds the same schema with each migration recorded
    once; rollback `--to` twice changes nothing the second time; a guarded column or table holding data refuses (3) with
    the schema unchanged, and `allowDataLoss` runs it; dry run changes nothing; an irreversible down (scratch folder)
    refuses (4) and prints the steps; a failing down statement leaves every step undone (1); a database migrated by a
    newer folder refuses (6); `migrationStatus` reports head, applied, pending.
  - **Add**: `migrationStatus`, `rollbackMigrations` in `src/shared/db/rollback.ts` (transaction, advisory lock, guard
    queries, tracking-row delete).

- [X] T004 [US2] [US4] [US5] The `status` and `rollback` db commands, the deployment confirmation and exit codes.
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

- [X] T005 [US6] Document the practice, the runbook and the dev workflow.
  - **Add / change**: `docs/migrations.md` (down format, dev workflow, expand/contract, per-migration table, runbook:
    roll back versus fix forward, backup fallback, the deploy contract), `docs/deploy.md` (link), `README.md` (scripts),
    `CLAUDE.md` (commands; every migration ships with a down and the round-trip test), constitution 1.4.0 (Principle V:
    downs), `specs/015-vm-ready/contracts/vm-stack.md` (pointer to the rollback contract).

## QA round 1 (on 016 @ 1fdeb00)

- [X] T006 [US3] One stderr line for every refusal and failure.
  - **Why**: the irreversible refusal (exit 4) put each manual step on its own stderr line; the contract promises one.
  - **Red first**: `cli.service.feature`: `describeFailure` gives exactly one line (no line break) for exit codes 1–6,
    including an irreversible refusal with several manual steps; the steps go to stdout (`DbFailure.stdout`).
    `rollback.db.feature`: the irreversible refusal's message is one line with the steps joined by "; ".
  - **Change**: `DbCommandError` carries optional `details` (printed on stdout); `rollback.ts`, `cli.ts`, `scripts/db.ts`.

- [X] T007 [US1] Harden the down checker.
  - **Why**: `DROP SCHEMA`, `DROP VIEW` / `DROP MATERIALIZED VIEW`, `UPDATE … SET`, `ALTER COLUMN … TYPE … USING` and
    comment-split keywords (`DROP /* c */ TABLE`) went unflagged; "cascade" in a trailing comment and quoted
    identifiers with spaces were false positives.
  - **Red first**: adversarial rows in `migrations.service.feature`.
  - **Change**: `migrations.ts` strips comments and string literals and masks quoted identifiers before matching;
    guards accept quoted identifiers (`-- guard: table "my table"`).

- [X] T008 [US3] Lock the guarded tables before checking them.
  - **Why**: a write between the guard check and the drop could slip data past the guard.
  - **Red first**: `rollback.db.feature`: while a rollback holds its locks (paused after the guard check), an insert
    into a guarded table waits until the rollback commits, then fails because the table is gone.
  - **Change**: `rollback.ts` runs `LOCK TABLE … IN ACCESS EXCLUSIVE MODE` on every existing guarded table, inside the
    transaction, before `holdsData`.

- [X] T009 [US2] `migrate` takes the rollback's advisory lock.
  - **Red first**: `rollback.db.feature`: while a session holds `pg_advisory_lock(hashtext('cms.migrations'))`,
    `runMigrations` waits, and runs once it is released.
  - **Change**: `migrate.ts` runs Drizzle's migrator on one dedicated connection holding the session-level advisory
    lock (released in `finally`).

- [X] T010 [US6] Contract fixes for devops (`contracts/rollback-cli.md`, marked "Changed in T010").
  - Migrate exit 1 can leave the schema forward (marking fails after migrating): run the idempotent
    `rollback --to "$prev_head"` on a migrate failure. Pass `--deployment` only when `CMS_DEPLOYMENT` is set.
    Re-running a deploy after a human-needed failure records the already-forward head as `prev_head`.

- [X] T011 [US2] [US3] [US4] Coverage gaps.
  - **Red first**: `rollback.db.feature`: a refused dry run (3); a missing down at rollback time (4); no `drizzle`
    schema (`--to <tag>` 2, `--to none` 0); a malformed down at rollback time (1, specified in the contract).
    `scripts.db.feature`: US4.1 (marked database, another name) and US4.3 (unmarked database with `--deployment`) on
    Postgres.

- [X] T012 [US6] Docs: development runs in WSL with the gates and Postgres in Docker containers.
  - **Change**: constitution (Principle V, Technology Stack; 1.5.0 MINOR), CLAUDE.md, README, `env.README.md` where they
    say "native, no Docker".

- [X] T013 `test:db` flake (beforeEach timeout) and leaked `cms_test_*_scratch` databases.
  - **Leak, found and fixed**: every passing run left one `cms_test_<hex>_scratch` database. The spec 015 T013 scenario
    "Concurrent marks …" repeated `Given an empty local database` after its Background, and the step replaced the first
    scratch database without dropping it (10 leftovers after 10 runs). The duplicate step is gone; the step now drops
    a previous scratch database before creating another (`scripts.db.steps.ts`, `rollback.db.steps.ts`); scratch
    databases are named `<run database>_<hex>_scratch`, and the global teardown drops every database with this run's
    prefix (also one a timed-out scenario left), never another run's. Verified: 0 leftovers after a run; a foreign
    `cms_test_*_scratch` and a look-alike prefix (`cms_test_abcd_…` vs `cms_test_abc_`) are kept.
  - **Timeout, not reproduced**: 5 sequential runs of `content-items.uploads.api` (slowest scenario 270 ms) and three
    full `test:db` runs at once plus the unit suite on the same Postgres (each 235–238 s instead of about 75 s; the
    uploads suite 16.6–17.1 s for 47 scenarios) all passed. Every request in the uploads steps is awaited (the parallel
    ones with `Promise.all`), so no scenario leaves work holding locks when the next `beforeEach` truncates; this
    matches spec 015 T014. The hook (`resetTestDatabase`: truncate every table, seed, `startCms`) is the heaviest step of
    each scenario, so a saturated host pushes it past Jest's 5 s first. No timeout was raised (a blanket timeout would
    hide a real hang); if it recurs, keep the whole log (`●` block and the suite's duration).

- [X] T014 [US4] [US5] Contract: decide `--deployment` from `status`, as devops implemented it.
  - **Change**: `contracts/rollback-cli.md` ("Changed in T014", **[T014]** markers): before every rollback the script
    reads the `deployment:` line of `db.js status` with the same image: `none` → no flag; equal to `CMS_DEPLOYMENT` →
    `--deployment <marker>`; anything else or `status` failing → run nothing, alert. The `deployment:` line (one line,
    `<marker>` as stored or `none`) and the order of the status lines are part of the contract; supersedes T010's
    "pass `--deployment` when `CMS_DEPLOYMENT` is set". `docs/migrations.md` follows.

- [X] T015 [US4] [US5] `CMS_DEPLOYMENT` is a safe token.
  - **Why**: the marker is printed on its own `deployment:` line and compared by the deploy script; a line break, odd
    characters or the name `none` (status's word for unmarked) would break or fool it.
  - **Red first**: `env.feature`: `none`, `Test`, `te st`, `1test`, `-test`, `test_1`, a line break, 33 characters are
    refused naming `CMS_DEPLOYMENT`; `test`, `production`, `pr-7`, `a`, 32 characters load. `cli.service.feature`:
    `migrate` refuses unsafe names before running any migration. `deployment.service.feature`: `markDeployment`
    refuses them without touching the database; the rule name by name. `app-options.feature`: `Test` → `testing`.
  - **Change**: `deploymentNameProblem` / `DEPLOYMENT_NAME` in `src/shared/db/deployment.ts`, used by `src/config/env.ts`
    (start-up), `markDeployment` and `migrateCommand`; `env.README.md`; contract line **[T015]**.

- [X] T016 [US2] `migrate` holds the lock at session level, with no nested transaction.
  - **Why**: T009 wrapped Drizzle's migrator in `db.transaction` and claimed Drizzle's transaction became a savepoint; it
    sent a second `BEGIN` instead (warnings "there is already a transaction in progress" / "there is no transaction in
    progress" on every migrate), and the code did not match the T009 text.
  - **Red first**: `rollback.db.feature`: two migrates at once both succeed, record every migration once, leave the
    migrations lock free and draw no transaction warning from Postgres (red: four warnings); a failing migration
    (`0015_probe`, after a working `0014_probe`) fails the run, leaves the schema and 14 tracking rows as before, and
    frees the lock; migrating over a single `pg.Client` (the `test:db` global setup) works and frees the lock; a migrate
    whose lock wait times out fails, migrates nothing and closes its pool connection rather than returning it.
  - **Change**: `migrate.ts` takes `pg_advisory_lock` on one dedicated connection (checked out of a pool, or the given
    client), runs `migrate()` on a Drizzle instance over it and unlocks in `finally`; `research.md` R9 corrected.

- [X] T017 [US4] [US5] Contract: the `--deployment` row of the flag table follows T014.
  - **Change**: `contracts/rollback-cli.md` still said "the deploy passes `"$CMS_DEPLOYMENT"`"; it now says the deploy
    passes the marker read from `status`'s `deployment:` line (equal to `CMS_DEPLOYMENT`), and no flag for `none`.

- [X] T018 Contract layout: the "Changed in T014" and "Changed in T010" sections sat under "## Commands" and split it
  from its "Same environment as the `migrate` service" paragraph.
  - **Change**: `contracts/rollback-cli.md` moves both change sections above "## Commands"; no wording changed.

- [X] T019 Docs: `env.README.md` "Local Postgres" steps numbered 1, 3, 4 after T012 dropped a step; now 1, 2, 3.

- [X] T020 [US2] Coverage gap: a usage error (exit 2) wins over a database nobody listens for.
  - **Test**: `scripts.db.feature`, against `127.0.0.1:1`: `rollback --steps two`, `rollback` without a target,
    `rollback --to … --steps 1` and an unknown command fail with exit code 2 and their usage message; the same rollback
    with valid flags fails with exit code 1 and "cannot reach Postgres at 127.0.0.1:1" (the control). Green on first
    run: the flags are parsed and the command looked up before the first query (the pool connects lazily), so this pins
    existing behaviour; no code change.
