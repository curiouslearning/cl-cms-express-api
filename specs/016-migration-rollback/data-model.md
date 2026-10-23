# Data model: down migrations and the tracking table

No application table changes. Two things are defined: the down file, and how the existing tracking table is used.

## Down file: `drizzle/down/<tag>.sql`

One per entry of `drizzle/meta/_journal.json`, named by its `tag` (`0013_session-profile` →
`drizzle/down/0013_session-profile.sql`). Statements are separated by `--> statement-breakpoint`, like the ups, and
run in file order. Directives are whole-line SQL comments:

| Directive | Meaning |
|---|---|
| `-- guard: table <table>` | The down destroys this table's rows; refuse unless it is empty or `--allow-data-loss` |
| `-- guard: column <table>.<column>` | The down destroys this column's values; refuse unless every value is null or `--allow-data-loss` |
| `-- irreversible: <reason>` | No automatic down. Every following `-- ` comment line is a manual step (at least one). The file holds no SQL statements |

Any other `--` comment is free text. Identifiers in directives are bare (`sessions.name`, lower case,
`[a-z_][a-z0-9_]*`) or double-quoted (`"My Table"."a b"`, a doubled `""` for a quote).

Rules checked by `npm test` (`src/shared/db/__tests__/migrations.service.feature`):

- every journal tag has a down file, and every down file has a journal tag;
- a reversible down has at least one statement; an irreversible one has a reason, at least one manual step and no
  statement;
- every `DROP TABLE|VIEW|MATERIALIZED VIEW <t>`, `TRUNCATE <t>` and `DELETE FROM <t>` has `-- guard: table <t>`;
  every `ALTER TABLE <t> DROP COLUMN <c>`, `ALTER TABLE <t> ALTER [COLUMN] <c> [SET DATA] TYPE …` and
  `UPDATE <t> SET <c> = …` has `-- guard: column <t>.<c>` (or a table guard on `<t>`);
- no `CASCADE`, no `DROP SCHEMA`; no unknown `-- <word>:` directive (`guard`, `irreversible` only);
- matching ignores comments (`DROP /* c */ TABLE` is a `DROP TABLE`) and string literals ('…', E'…', $tag$…$tag$),
  and keeps quoted identifiers whole and case-sensitive: guard them quoted (`-- guard: table "My Table"`); bare names
  are folded to lower case, like Postgres does (T007).

Example (`0013_session-profile`):

```sql
-- Down of 0013_session-profile: removes the profile columns added at sign-in (restored at the next sign-in).
-- guard: column sessions.picture
-- guard: column sessions.name
ALTER TABLE "sessions" DROP COLUMN "picture";
--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN "name";
```

Irreversible example (future):

```sql
-- irreversible: 0042 dropped engines.legacy_url and its values; the down cannot bring them back.
-- 1. Restore engines.legacy_url from the pre-deploy backup: pg_restore -t engines … into a scratch database.
-- 2. ALTER TABLE engines ADD COLUMN legacy_url text; then copy the values across by slug.
-- 3. DELETE FROM drizzle.__drizzle_migrations WHERE created_at = <when of 0042>.
```

## Tracking table: `drizzle.__drizzle_migrations` (Drizzle's, unchanged)

`(id serial, hash text, created_at bigint)`; `created_at` = the journal entry's `when`. A row maps to the tag whose
`when` equals it.

- **Head**: the tag of the row with the greatest `created_at`; `none` when the table is missing or empty; `unknown`
  when that `created_at` is not in the image's journal.
- **Rollback of N**: run N's down, then `DELETE FROM drizzle.__drizzle_migrations WHERE created_at = <when of N>`, in the
  rollback's single transaction.
- **Re-apply**: Drizzle's `migrate` applies every entry with `when` greater than the head's `created_at`, so the rolled
  back migrations are applied again with fresh rows.

## Code (shared infrastructure, `src/shared/db/`)

- `migrations.ts`: `readJournal(folder)`, `parseDown(tag, text)`, `readDown(folder, tag)`, `checkMigrations(folder)` (the
  rule list above, as problems).
- `rollback-plan.ts` (pure): `planRollback(journal, applied, target)`, `headOf`, `pendingOf`.
- `rollback.ts`: `migrationStatus(db, folder)`, `rollbackMigrations(db, options)`, `formatRollback`.
- `exit-codes.ts`: `DB_EXIT`, `DbCommandError` (message + exit code), `exitCodeOf`, `outcomeOf`.
- `cli.ts`: the `status` and `rollback` commands, argument parsing, the deployment confirmation, `describeFailure`.
