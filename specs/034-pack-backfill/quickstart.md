# Quickstart: Backfill packs (spec 034)

## Locally (a database you can throw away)

Inside the gates container (README "Local Postgres"), on a migrated and seeded database whose rows have no pack values:

```
npm run db:backfill-packs -- --dry-run   # 13 "would extract …", exit 0
npm run db:backfill-packs                # 13 "done", files under data/content/static/packs/<id>/
npm run db:backfill-packs                # 13 "skipped"
```

The uploads store is `OBJECT_STORE_DIR` (default `data/objects`); the server writes the fixture ZIPs there on its first
start (`contentItemBlobs`), so start the API once first, or the items are reported missing.

## On test (Miguel)

After deploying an image with this command, back up the database, then run in the `migrate` container (README
"Backfilling packs"): `--dry-run --deployment test` first, read the report, then `--deployment test`. Expected: every
item done or skipped, the language packs with no icon listed, exit 0; a second run all skipped.
