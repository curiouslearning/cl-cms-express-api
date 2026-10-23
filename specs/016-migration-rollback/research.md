# Research: Reversible migrations and a schema rollback

## R1. Where downs live and how they are applied

Drizzle (drizzle-orm 0.45 / drizzle-kit 0.31) has no down migrations. Its migrator reads `drizzle/meta/_journal.json`,
reads the newest row of `drizzle.__drizzle_migrations` (`order by created_at desc limit 1`) and applies, in one
transaction, every journal entry whose `when` is greater than that row's `created_at`, inserting `(hash, created_at =
when)` for each.

**Decision**: a paired, hand-written `drizzle/down/<tag>.sql` per journal entry, applied by our own
`db rollback`. It uses Drizzle's `--> statement-breakpoint` separator and adds comment directives (`-- guard:`,
`-- irreversible:`). The `down/` folder ships in the image with the rest of `drizzle/` (the Dockerfile copies the whole
folder).

Alternatives considered:

| Option | Why not |
|---|---|
| Down SQL inside the up file (a `-- down` section) | Drizzle hashes and runs the whole up file, so any down text would run on `migrate`. Editing applied ups also changes their hash |
| Downs in TypeScript (`drizzle/down/<tag>.ts`) | Needs a build step or tsx in the image for SQL that is static; SQL files review like the ups |
| Regenerate the previous schema with drizzle-kit (`generate` against an older snapshot) | drizzle-kit has no "diff to previous snapshot" command; it would also produce destructive SQL with no guard |
| Restore from a backup / `pg_dump` taken before migrate | Kept as the last resort in the runbook (it also undoes data written since), but too coarse as the routine mechanism, and the dump must be taken by the deploy script |
| A migration tool with downs (node-pg-migrate, Flyway, Atlas) | A second migration system next to drizzle-kit, a new dependency, and the existing 14 migrations would need porting |

## R2. Tracking: how a rollback is recorded

**Decision**: rolling back migration N runs its down and deletes the tracking row whose `created_at` equals N's
`when`, in the same transaction. Drizzle then sees the previous migration as the newest row and re-applies N on the
next `migrate`. Nothing else is recorded: the journal (`_journal.json`) is never changed (it is code), and no second
tracking table is needed.

Alternatives: marking rows as reverted (a new column in Drizzle's table: Drizzle's `order by created_at desc limit 1`
would still see them and skip re-applying); editing the journal at runtime (the image's files are read-only and shared
by every database).

A row maps to a tag through `created_at = when`. A row with a `created_at` the image's journal does not have was
written by a newer image: `status` reports `head: unknown` and rollback refuses (exit 6), because this image has no down
for it.

## R3. Destructive downs: flag, refusal, or irreversible

The ups 0000–0011 create tables, 0012 adds `apps.schema_fetched_at`, 0013 adds `sessions.name` and `sessions.picture`. Their
downs drop exactly what the up created, so every down is automatic. Dropping loses whatever was written since.

**Decision**: data-aware guards instead of a blanket flag. Each down declares the tables and columns it destroys
(`-- guard: table <t>`, `-- guard: column <t>.<c>`). Before running anything, the rollback checks every guard of every
step: a table with at least one row, or a column with at least one non-null value, holds data. If any holds data and
`--allow-data-loss` is not given, the whole rollback is refused (exit 3) with the list. Empty objects need no flag, so
the common case (roll back a release whose new column or table has not been written yet) runs unattended, and a
rollback that would destroy real data always needs a human.

`npm test` checks that every `DROP TABLE`, `DROP COLUMN`, `TRUNCATE` and `DELETE FROM` in a down has a matching guard,
and that no down uses `CASCADE` (it would drop objects no guard names).

Per migration:

| Migration | Down | Guards (need `--allow-data-loss` when they hold data) |
|---|---|---|
| 0000_engines | drop `core_slugs`, `cores`, `engine_slugs`, `engines` | the four tables |
| 0001_languages | drop `languages` | table |
| 0002_users | drop `users` (its index goes with it) | table |
| 0003_mcp_tokens | drop `mcp_tokens` | table |
| 0004_manifests | drop `manifests` | table |
| 0005_content_items | drop `content_item_versions`, `content_items` | both tables |
| 0006_upload_claims | drop `upload_claims` | table |
| 0007_publishing | drop `publishing_state` | table |
| 0008_sessions | drop `sessions` | table |
| 0009_previews | drop `previews` | table |
| 0010_phonics | drop `grapheme_sounds`, `graphemes`, `phonemes`, `word_segments`, `words` | the five tables |
| 0011_apps | drop `app_contents`, `apps` | both tables |
| 0012_apps_schema_fetched_at | drop column `apps.schema_fetched_at` | column (when an app's schema was last fetched; refetched on demand) |
| 0013_session-profile | drop columns `sessions.picture`, `sessions.name` | both columns (copied from the Firebase profile at sign-in; restored at the next sign-in) |

None is irreversible. A future migration whose down cannot be automatic (it drops data in its up, rewrites values
lossily, or splits a column) ships an `-- irreversible:` down with manual steps; rollback never crosses it (exit 4).

Alternatives: a blanket `--allow-data-loss` for any drop (would be required for every real rollback, so operators learn to
always pass it, which defeats it); marking table drops irreversible (they are mechanically reversible; the data is the
problem, which the guard measures).

## R4. Rollback on a marked (deployed) database

**Decision**: allowed, because the deploy rollback needs it, but only with `--deployment <name>` equal to
`cms_deployment.marker`. A developer whose SSH tunnel makes the VM's database look local cannot roll it back by
accident; the deploy script passes `--deployment "$CMS_DEPLOYMENT"`. An unmarked database refuses `--deployment` (the
operator meant another database). Refused: exit 5, before any change.

Alternatives: forbid rollback on marked databases (leaves the image rollback with a forward schema: the problem this
feature solves); accept `CMS_DEPLOYMENT` from the environment as the confirmation (the deploy env always carries it, so
it would confirm nothing).

## R5. Exit codes

The deploy script must tell "nothing changed, safe to switch images" from "a human must decide". Codes: 0 done (also
nothing to do), 1 failed (database or unexpected error; the transaction rolled back), 2 usage, 3 data loss needs
`--allow-data-loss`, 4 irreversible step, 5 deployment confirmation, 6 a migration this image does not know. 1–6 all
leave the schema as it was. Usage errors of the other db commands (an unknown command) also exit 2.

## R6. Proving the round trip

**Decision**: `npm run test:db` walks the journal on one scratch database: for each migration i, migrate to i (a
temporary copy of `drizzle/` whose journal stops at i, so hashes and `when` are the real ones), snapshot the schema,
roll back one step, compare with the snapshot taken at i-1 (or the empty schema), migrate to i again and compare with
the snapshot at i. The snapshot reads `pg_catalog` for the `public` schema: columns (relative order, type with
modifiers, nullability, default), constraints (`pg_get_constraintdef`), indexes (`indexdef`), sequences, views and
enum types, plus the number of tracking rows. New migrations are covered automatically because the walk is driven by
the journal.

Alternative: compare against drizzle-kit's `meta/<n>_snapshot.json`: a different representation that would need a
translator, and it describes the intended schema, not what the SQL did.

## R7. Which image runs the rollback

The previous image's `drizzle/` has no downs for the migrations the new image added, so the rollback runs with the
**new** image, before switching back. The deploy script records the head with the new image's `status` before
`migrate`, then on a failed smoke test runs the new image's `rollback --to <recorded head>`. A previous image asked to
roll back past what it knows refuses (exit 6). Recording the database's own head, rather than reading the previous
image's journal, works for the first deploy too (the previous image may predate `status`).

## R8. Expand/contract

So that "previous image on the new schema" always works (and the schema rollback is an option, not a necessity):

- **Expand** releases only add: new tables, nullable columns or columns with defaults, new indexes (concurrently
  where large). The previous image ignores them.
- **Contract** releases remove or tighten what no running image uses any more, one release after the code stopped
  using it: drop a column, add `NOT NULL`, drop a table.
- Renames are expand (add new, write both, backfill) then contract (drop old) across releases; never `RENAME` in one step.
- A contract migration's down can recreate the column but not its data: it is still automatic (restores the
  structure, empty) and says so in a comment, or is `irreversible` when the structure alone would break the previous
  image (for example a `NOT NULL` column with no default).

## R9. Locking

The rollback transaction takes `pg_advisory_xact_lock(hashtext('cms.migrations'))` first, so two rollbacks serialise and
the second plans from the committed state. `migrate` takes the same key (T009, corrected in T016): `runMigrations`
checks out one dedicated connection, takes `pg_advisory_lock(hashtext('cms.migrations'))` at session level there, runs
Drizzle's migrator on that connection (Drizzle's own single transaction, so a failing migration rolls back every
migration of the run) and unlocks in `finally` (a connection that cannot unlock is destroyed, never returned to the
pool). Session and transaction advisory locks on one key conflict, so a migrate and a rollback started together run
one after the other. No transaction wraps the migrator: T009 first wrapped it in `db.transaction`, and Drizzle's
`dialect.migrate` then sent a second `BEGIN` on that connection (not a savepoint), so Postgres warned "there is already
a transaction in progress" and, at the outer `COMMIT`, "there is no transaction in progress" on every migrate. The rollback also locks its guarded tables before checking them
(T008).
