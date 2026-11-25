# Contract: `db backfill-packs` (spec 034)

```
npm run db:backfill-packs -- [--dry-run] [--deployment <name>]
node dist/db.js backfill-packs [--dry-run] [--deployment <name>]
```

## Settings

`DATABASE_URL` (or the Cloud SQL settings), the uploads store (`OBJECT_STORE_DRIVER`, `OBJECT_STORE_DIR`,
`GCS_CMS_BUCKET`), the content store as the API reads it (`data/content`, or `GCS_CONTENT_BUCKET` with the gcs driver),
`PACK_MAX_FILES` and `PACK_MAX_BYTES`. Whatever `DATA_SOURCE` says, it works on the database.

## Checks, in order (nothing is read from the stores or written before they pass)

| Check | Exit |
|---|---|
| unknown flag, an argument, `--deployment` without a value | 2, with `usage: db backfill-packs [--dry-run] [--deployment <name>]` |
| marked database without `--deployment <marker>`, another name, or `--deployment` on an unmarked one | 5 |
| the database has a migration this image does not know | 6 |
| a migration is pending | 7 |

## Output (stdout)

```
db:backfill-packs: done (<database>)
dry run: nothing is written                                     ← dry run only
<id> engine ftm v1: done (extracted the pack, set the row)
<id> lang ftm/es v1: done (cleaned a half-written pack, extracted the pack, copied the icon, set the row)
<id> lang ftm/fr v2: skipped (already complete)
<id> lang ftm/en v1: would extract the pack, copy the icon, set the row      ← dry run
<id> core crwp/the-cat v1: failed: <reason>
<id> engine crwp v1: missing: the stored ZIP "zips/…" is not in the uploads store
language packs with no icon (the app list hides them until they get one): 1
  <id> lang ftm/xx v1
done: 3, skipped: 1, failed: 1, missing: 1                     ← dry run: "would do: 3, skipped: …"
```

When any item failed or is missing: exit 1; stderr `db:backfill-packs: failed: <n> item(s) failed or are missing a
stored file; the other items were backfilled (see the report)` (a dry run: `...; dry run: nothing was written (see the
report)`); the report lines above on stdout. Otherwise exit 0. Clean-up problems (a delete that failed) are logged on
stderr as JSON lines. Another run holding the lock: exit 1, `another backfill-packs is running on this database`,
nothing done (T008).

## Guarantees

- Uploads store: read only. Rows: only the four pack columns, only where null.
- Content store: create-only writes of exactly what an upload of the same ZIP and icon would write (spec 028);
  deletes only keys under the item's own `static/packs/<id>/files/` and only for a pack without a manifest.
- A second run after a successful one: every item skipped, nothing written, exit 0.
