# Research: Copy content from test to prod

## R1. Table data: generic JSON rows, not per-feature repositories

- **Decision**: read each moved table with `select row_to_json(t) from <table> t` and write with
  `insert into <table> overriding system value select * from json_populate_recordset(null::<table>, $rows::json)`.
- **Rationale**: exact copies (ids, timestamps, json columns, `seq` values) whatever each table's TypeScript shape;
  one code path for 25 tables. Postgres converts types both ways; timestamps keep their instant. `overriding system
  value` is needed for `generated always as identity` columns (`app_schema_activations.seq`,
  `app_content_versions.seq`) and is accepted on tables without one.
- **Alternatives**: repository methods per feature (they generate ids and timestamps, so not a copy); `pg_dump` with
  a table list (needs the client tools in the image and a database user that can dump; cannot drop excluded
  languages' rows; no file copy).

## R2. Counters after the copy

- **Decision**: after the inserts, for every column of a moved table that has a sequence
  (`pg_get_serial_sequence(table, column)` not null; serial and identity), `setval` to the column's maximum (or reset
  to 1 with `is_called = false` when the table is empty).
- **Rationale**: the next upload's `seq` must continue after the copied rows.

## R3. One transaction, one lock, files first

- **Decision**: the apply opens one transaction, takes `pg_try_advisory_xact_lock(hashtext('cl-cms:copy-load'))`,
  re-checks that every moved table is empty, writes the files (create-only), inserts the rows, resets the counters,
  commits.
- **Rationale**: rows never point to files that are not there; a failure rolls every row back; a second load waits
  for nothing and refuses at once. Files written before a failure stay (they are create-only copies of the bundle's
  own files) and a new load skips them when their checksum matches.

## R4. Bundle format

- **Decision**: a folder with `bundle.json`, `tables/<table>.json` (a JSON array, rows sorted by their JSON text),
  `files/uploads/<key>` and `files/content/<key>`. SHA-256 (hex) for each table file and each media file.
- **Rationale**: inspectable with ordinary tools; copied with `gcloud storage cp -r`; files keep their keys as paths,
  and every key is checked with its store's key rule before it becomes a path, so `..` cannot escape.
- **Alternatives**: one archive (a ZIP or tar): harder to inspect, and needs an archive writer the repo does not have.

## R5. Which files move

- **Decision**: uploads store: every non-null value of `graphemes.image_key`, `grapheme_sounds.audio_key`,
  `words.audio_key`, `syllables.audio_key`, `sentences.audio_key`, `ui_texts.audio_key`, `content_items.storage_key`,
  `content_items.icon_storage_key` among moved rows. Content store: for each moved content item, every key under
  `static/packs/<id>/` and `static/icons/<id>.png` when present. Not `static/v2/` (Publish regenerates it).
- **Rationale**: the stores' key patterns (DEVSPEC 8.3). A content item whose `pack_bytes` is set must have its
  `static/packs/<id>/manifest.json`; when it does not, that is a missing file. Older items without a pack are fine
  (the runbook runs `backfill-packs` on the target, as #50 lists).

## R6. Guards reused from the db commands

- **Decision**: `confirmDeployment` (as `db:rollback`) for `--deployment`; `migrationStatus` for the schema head; the
  exit codes of `exit-codes.ts` plus a new 8 for "target not empty or file conflict".
- **Rationale**: the operator already knows these; deploy scripts read exit codes.

## R7. Testing without Postgres

- **Decision**: the core takes a `CopyTables` port; a memory implementation (snapshot and restore for the
  transaction, a lock flag) serves the service scenarios. The Postgres implementation has a `.db.feature` that runs in
  `npm run test:db` only.
- **Rationale**: this machine has no Postgres or Docker (`docker info` fails), and the task forbids any real database.
  The Postgres port is small and generic, so its scenarios are few; they must run in CI before merge.
