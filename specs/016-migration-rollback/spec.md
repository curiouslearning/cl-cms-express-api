# Feature Specification: Reversible migrations and a schema rollback

**Feature Branch**: `016-migration-rollback` (from `015-vm-ready` @ `25d9f1b`)
**Created**: 2026-10-22
**Status**: Ready for implementation
**Input**: Every migration has an up and a down (or explicit manual instructions where a down cannot be automatic),
and there is a rollback path when a deploy's migration, or the release after it, goes bad. On the test VM,
`deploy-vm.sh` (cl-cms-infra-tofu, devops-owned) runs the `migrate` compose service before switching to the new API
image and switches back to the previous image pins when the smoke test fails; today that leaves the schema migrated
forward. This feature makes "previous image + previous schema" possible and defines the contract devops wires in. The
deploy script itself is not changed here.

## User Scenarios & Testing *(mandatory)*

### US1 - Every migration can be undone, or says how (P1)

1. **Given** the committed migrations `drizzle/0000_engines` … `drizzle/0013_session-profile`, **Then** each has a down
   file `drizzle/down/<tag>.sql` holding the SQL that returns the schema to the previous migration's schema, or an
   `irreversible` note with manual steps.
2. **Given** a new migration generated with `npm run db:generate` and no down file, **When** `npm test` runs, **Then** it
   fails naming the migration. A down file with no matching migration, a malformed directive, an `irreversible` note
   without manual steps, or a down that drops, truncates or deletes without declaring a guard for that table or column,
   also fails `npm test`.

### US2 - Roll the schema back to a named migration (P1)

1. **Given** a database at `0013_session-profile`, **When** the operator runs `db rollback --to 0011_apps`, **Then** the
   downs of `0013` and `0012` run newest first in one transaction, their rows leave `drizzle.__drizzle_migrations`, the
   report names what was rolled back and the new head, and the exit code is 0.
2. **Given** the same command is run again, **Then** nothing changes, it reports that the head already is `0011_apps`
   and exits 0 (idempotent; safe to re-run after a crash, because the transaction either committed or did not).
3. **Given** a rolled-back database, **When** `db migrate` runs, **Then** the rolled-back migrations are applied again and
   every migration is recorded once.
4. **Given** `--steps <n>` instead of `--to`, **Then** the newest `n` applied migrations are rolled back (a developer
   convenience; not idempotent, so deploy scripts use `--to`). `--to none` rolls back every migration.
5. **Given** `--dry-run`, **Then** the plan and the guard results are reported, nothing changes, and the exit code is what
   the real run would return.
6. **Given** a down statement fails part-way, **Then** nothing is rolled back (the whole rollback is one transaction),
   the error is reported and the exit code is 1.

### US3 - A rollback never destroys data silently (P1)

1. **Given** a down that drops a table or column (declared as a guard), **When** that table has rows or that column has
   a non-null value, **Then** the rollback is refused before anything changes, naming each table or column that holds
   data and the `--allow-data-loss` flag, with exit code 3.
2. **Given** the same with `--allow-data-loss`, **Then** the rollback runs and the report names what was dropped with data.
3. **Given** the guarded objects are empty (the usual case right after a bad deploy: a new column nobody has written
   yet), **Then** the rollback runs without the flag.
4. **Given** a migration whose down is `irreversible`, **When** a rollback would cross it, **Then** it is refused before
   anything changes, printing the note's reason and manual steps, with exit code 4. No flag overrides it.

### US4 - A deployed database needs the deployment named (P1)

1. **Given** a database marked as the deployment `test` (`cms_deployment.marker`, spec 015), **When** rollback runs
   without `--deployment test`, or with another name, **Then** it is refused before anything changes, with exit code 5.
2. **Given** `--deployment test` on that database, **Then** the rollback runs (the other safeguards still apply).
3. **Given** an unmarked database and `--deployment <name>`, **Then** it is refused with exit code 5 (the operator meant
   another database).

### US5 - The image can tell where the schema is (P1)

1. **Given** any database, **When** `db status` runs, **Then** it prints a stable `head: <tag>` line (`none` on an empty
   database), the number of applied and known migrations, the pending ones, and the deployment marker.
2. **Given** the database has applied a migration this image does not know (it was migrated by a newer image), **Then**
   `status` prints `head: unknown`, and `rollback` refuses with exit code 6 telling the operator to run it with the image
   that applied that migration.

### US6 - Operators and developers know the practice (P2)

1. The docs describe: the down file format and the dev workflow (generate, write the down, run the round-trip test);
   expand/contract so the previous image keeps working on the new schema; when to roll the schema back versus fix
   forward; the runbook for the VM, and the contract for `deploy-vm.sh` (commands, flags, exit codes, order).
2. CLAUDE.md and the constitution state that every new migration ships with its down and that the round-trip test
   covers it.

### Edge Cases

- A target tag the image does not know, `--to` and `--steps` together or neither, `--steps` larger than the number of
  applied migrations, a target newer than the head: usage error, exit 2, nothing changes.
- A database with no `drizzle` schema yet: `status` says `head: none`; rollback has nothing to do (exit 0) unless asked
  for a tag, which is then "not applied" (exit 2).
- Two rollbacks at once: serialised by a transaction-scoped advisory lock; the second finds the work done.
- A rollback with the previous image (whose `drizzle/` lacks the newer downs): refused, exit 6.
- `migrate` itself failing: Drizzle applies all pending migrations in one transaction, so the schema is unchanged and no
  rollback is needed.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `drizzle/down/<tag>.sql` exists for every journal entry; format in `data-model.md`.
- **FR-002**: Down SQL for 0000–0013 returns the schema exactly to the previous migration's schema (tables, columns,
  types, nullability, defaults, constraints, indexes, sequences).
- **FR-003**: `node dist/db.js rollback (--to <tag|none> | --steps <n>) [--allow-data-loss] [--deployment <name>]
  [--dry-run]` and `npm run db:rollback -- …`; one transaction; tracking rows removed so a later `migrate` re-applies.
- **FR-004**: Guards: a down's `-- guard: table <t>` / `-- guard: column <t>.<c>` objects are checked for data before
  anything runs; with data and no `--allow-data-loss`, refuse (exit 3).
- **FR-005**: `-- irreversible:` downs are never run; refuse with the manual steps (exit 4).
- **FR-006**: Marked databases require `--deployment` equal to the marker; unmarked ones refuse it (exit 5).
- **FR-007**: `node dist/db.js status` / `npm run db:status` with the stable `head:` line.
- **FR-008**: Exit codes: 0 done (nothing to do included), 1 failed (database or unexpected error; nothing changed),
  2 usage, 3 data loss needs `--allow-data-loss`, 4 irreversible step, 5 deployment confirmation, 6 the database has a
  migration this image does not know. Every refusal happens before any change.
- **FR-009**: `npm test` fails when a migration has no down or a down breaks the format rules (US1.2).
- **FR-010**: `npm run test:db` proves, for every migration in the journal, up → down → up, with the schema after the
  down equal to the schema migrated to the previous migration, and the schema after the second up equal to the first.
- **FR-011**: Docs (`docs/migrations.md`, `docs/deploy.md`, README, CLAUDE.md, constitution) and the devops contract
  (`contracts/rollback-cli.md`).

### Key Entities

- **Down migration**: per journal tag; reversible (statements + guards) or irreversible (reason + manual steps).
- **Tracking row**: `drizzle.__drizzle_migrations (id, hash, created_at)`; `created_at` is the journal entry's `when`,
  which is how a row maps to a tag.

## Success Criteria *(mandatory)*

- **SC-001**: 14 of 14 existing migrations round-trip on Postgres 16 in `npm run test:db`.
- **SC-002**: Removing any one down file makes `npm test` fail.
- **SC-003**: A rollback over a table or column holding data never runs without `--allow-data-loss`.
- **SC-004**: Running the same `rollback --to` twice changes nothing the second time and exits 0.
- **SC-005**: Devops can wire `deploy-vm.sh` from `contracts/rollback-cli.md` alone.

## Assumptions

- Per-migration decision for 0000–0013: every down is automatic (all ups create tables or add nullable columns); every
  down that drops a table or column is guarded, so it needs `--allow-data-loss` only when that object holds data. None
  is irreversible. Details in research.md R3.
- Rollback is allowed on a marked database (the deploy rollback needs it) behind `--deployment <name>`; it is not a
  local-only command, like `migrate`.
- The rollback is run with the image that applied the migrations being rolled back (the new image); the previous
  image does not carry their downs.
- The deploy script, the compose file and CI are devops'; this feature only defines the contract.
