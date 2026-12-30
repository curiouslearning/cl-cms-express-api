# Prod cutover runbook: content from test to prod

> **Not yet cleared to run against production.** An independent review (Git Issue #84) found the problems below.
> Until each is fixed or accepted in writing, use these tools only for trials into throwaway databases and buckets.
>
> - [x] (a) `app_content_versions.resolved` keeps the source environment's API origin in every `...Url`, so copied
>   gameplay documents point at test. **Fixed** (Git Issue #105): the bundle records the source's API base; the load
>   replaces it with the target's in the URLs the API made, in every version (review of #106: not only the newest).
> - [x] (b) Nothing ties the object stores (`OBJECT_STORE_DRIVER`, `GCS_CMS_BUCKET`, `GCS_CONTENT_BUCKET`) to the marked
>   database, and the reports do not name them: a load with the `local` driver or the wrong buckets still verifies
>   "ok". **Fixed** (Git Issue #105): a load refuses the `local` driver on a marked database, and on any target for a
>   store the bundle's source kept in GCS, and needs `--uploads-bucket` and `--content-bucket` equal to the
>   configured buckets (and never the source's); every report names both stores.
> - [x] (c) The requirement lists (`engine_requirement_versions`, `requirement_activations`) are left behind, so on the
>   target every app checks as `no-requirements` and the published `assets` differ from the source. **Fixed** (Git
>   Issue #105): both tables move, after the engines and books.
> - [x] (d) `copy-verify` compares row counts and file bytes, not row contents. **Fixed** (Git Issue #105): it also
>   compares each table's row digest, recorded at export and recomputed on the target.
> - [x] (e) The Postgres test seeds about 3 of the 25 moved tables, and no test runs export → load → verify end to end.
>   **Fixed** (Git Issue #105): the Postgres scenarios put a row in every one of the 27 moved tables and run the three
>   commands end to end between two databases (`npm run test:db`).
> - [x] (f) File uploads run inside the database transaction. **Fixed** (Git Issue #105): the files are written
>   first, create-only, outside any transaction; then the rows in one transaction.
> - [x] (g) The export reads the tables in separate statements, not from one snapshot. **Fixed** (Git Issue #105):
>   the export reads the schema head, the deployment marker and every moved table in one read-only, repeatable-read
>   snapshot, in UTC.
> - [x] (h) The runbook lacks the container command with a bundle volume, the API restart after the load, an undo, and
>   what to do when the commit's outcome is unknown (the ambiguous-commit case). **Fixed** (Git Issue #105): see
>   "Running the commands", steps 4a and 5a, "When the commit's outcome is unknown" and "Undo" below.
>
> The tools stay limited to trials until the fixes have passed a trial into throwaway databases and buckets and the
> review of Git Issue #105 accepts them; then this notice is removed.

Spec 084 (Git Issue #84, task M3 of the Cutover Plan's Data migration tab). Done once, by a person, after prod exists
(#50). The tools and the verify report are described in `docs/content-copy.md`; read it first.

Before starting:

- Prod runs the **same image** as test, and its database is migrated (`node dist/db.js migrate`) and marked
  `CMS_DEPLOYMENT=prod`.
- Prod's database tables are empty and its buckets hold no packs or icons; step 4b records the content bucket's
  `static/packs/` and `static/icons/` ("The content bucket record" below), and "Undo" step 4 depends on that record. A trial into a throwaway
  database has passed (the issue's last part).
- You know the QA languages on test to leave behind, and who signs off each language (open question in #84).
- **Confirm gcloud's output for the content bucket record**, once, before the cutover day. Make a throwaway bucket for
  it and run the record's commands ("The content bucket record") for five cases: (1) an empty prefix, (2) a prefix
  holding one object, (3) a bucket name that does not exist, (4) a bucket you have no permission on, (5) an account
  that passes `buckets describe` but lacks `storage.objects.list` (for example one with only
  `storage.buckets.get`). Write each
  case's stdout, stderr and exit code into that section of this runbook, and remove its "Unconfirmed" notice in the
  same change. Until this is done, "Undo" step 4 uses the one-by-one path only. Delete the throwaway bucket after.
- **Rehearse the export before the cutover day.** Run step 2's command against test into a new scratch folder (for
  example `$DB copy-export --out /bundle/rehearsal --exclude-language <qa>... --api-base <test API base>` with test's
  settings). The export only reads test's database and buckets, but it writes the whole bundle (every moved row and
  every file they point to, so roughly the size of test's uploads and public packs) to `/mnt/data/copy-bundle/` on
  the stack's data disk, which the database and the API also use. Before running it, check the free space there
  (`df -h /mnt/data`) against that size (`gcloud storage du -s gs://<test uploads bucket> gs://<test content
  bucket>/static` gives the files' share; the table rows come on top, roughly the size of test's content tables,
  which `\dt+` in `psql` shows); if it does not fit with room to spare, mount a folder on another disk at `/bundle`
  instead. Step 2 on the day repeats this check, as the buckets and the free space may have changed. It also holds one read-only snapshot open for the whole table read: run it at a quiet time and
  tell staff, rather than treating it as invisible. It must end with exit 0; settle any missing files or URLs
  outside the API base (step 2's "If it fails") before the day, and decide the `warning: typed link` lines it
  prints. Then delete the scratch folder (it holds staff emails).
- Every command below runs with the settings of the environment it names. Before each, check `DATABASE_URL` (or the
  Cloud SQL settings), `GCS_CMS_BUCKET` and `GCS_CONTENT_BUCKET`, and run `node dist/db.js status`: its `deployment:`
  line must name the environment you mean.

### Running the commands

The image carries the db CLI; run each command as the stack's one-off `migrate` container on that environment's VM
(the pattern of `docs/deploy.md`), with the bundle folder mounted at `/bundle` (writable by the image's user `node`,
uid 1000). Below, `$DB` stands for:

```sh
cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env --profile migrate run --rm --no-deps -T -v /mnt/data/copy-bundle:/bundle migrate node dist/db.js
```

so step 2 is `$DB copy-export --out /bundle/content ...`, and every `<bundle>` below is `/bundle/content`. The
container has the environment's own settings (`DATABASE_URL`, `OBJECT_STORE_DRIVER`, the buckets, `PUBLIC_API_BASE`).
The export may take test's base from `PUBLIC_API_BASE`; give `--api-base` anyway. On prod, `copy-load` and
`copy-verify` need `--api-base` with prod's own base: a marked database does not use `PUBLIC_API_BASE` in its place,
test's base is refused there (exit 5), and so is a base that is not prod's own `PUBLIC_API_BASE` when the container
has one (exit 5, naming both).

| # | Step | Command or page | Check | If it fails |
|---|---|---|---|---|
| 1 | **Freeze test**: tell staff authoring stops; no uploads, edits or publishes until step 10. | message to staff | Nobody is editing (ask). | Wait. A change after step 2 is lost on prod. |
| 2 | **Export test.** First repeat the rehearsal's free-space check for the bundle's folder. | `node dist/db.js copy-export --out <bundle> --exclude-language <qa>... --api-base <test API base> > export.txt 2>&1; echo "exit $?"` with test's settings, then read `export.txt` | Exit 0; the report's last line counts rows and files and shows `0 missing` and the number of typed link warnings; attach `export.txt` to the cutover record; the `api base:` line names test's base. Any `warning: typed link ...` lines are links an editor typed under test's base: save them with the cutover record and decide each one (`docs/content-copy.md`, "The API base in gameplay documents"). | Exit 1 with missing files: find out why (a file deleted by hand?). Fix test, or re-run with `--allow-missing` only if the files are truly gone, and note them. Exit 1 listing URLs outside the API base: if the base you gave is not test's `PUBLIC_API_BASE`, give that and export again. If the export with test's own base still lists URLs, or the list holds more than one base, the documents were resolved under more than one base (every version is checked): no flag fixes that. It is a code or data decision for the developers, not a flag change; stop the cutover until they have settled it, then export again. Exit 2: wrong folder or language code, or the API base is unknown (give `--api-base`). |
| 3 | **Move the bundle** to where the prod command runs (a private bucket or the operator's machine). | `gcloud storage cp -r` | The folder has `bundle.json`. | The load's checksum check catches a broken copy (step 4). |
| 4 | **Dry run on prod.** | `node dist/db.js copy-load --bundle <bundle> --deployment prod --uploads-bucket <prod uploads bucket> --content-bucket <prod content bucket> --api-base <prod API base>` with prod's settings | Exit 0; `dry run: nothing was written`, the planned rows and files, prod's buckets and `api base: <test> -> <prod>`. On the **first dry run of the cutover, before any apply**, the files line must show `0 already present`. Keep that report with the cutover record. A later dry run of the same cutover (after a failed apply or an unknown outcome) counts the files its own earlier attempt wrote as already present: that is expected. | First dry run, exit 0 but files already present: prod's buckets already hold some of the bundle's files with the same bytes, and "Undo" could not tell them from the files the load writes. Stop, find which keys with "Finding the bundle's files already in prod's buckets" below, find out why, and save that list and the reason in the cutover record before going on. 1: the bundle is damaged, copy it again. 2: a flag is missing or wrong (`--api-base` is required on prod). 5: wrong database or `--deployment`, buckets that are not prod's, test's API base given for prod, or an `--api-base` that is not prod's `PUBLIC_API_BASE` (the message names both: find out which is wrong). 6/7: migrate prod with the image test runs. 8: prod is not empty, or a bucket holds other files: stop and find out why. |
| 4a | **Back up prod's database** (a dump or a disk snapshot), so "Undo" has a way back. | `pg_dump` / VM disk snapshot | The backup exists and names the time. | Do not apply without it. |
| 4b | **Record prod's public packs and icons before the load**, so "Undo" knows what was there. | the commands of "The content bucket record" below | Access proved (the bucket's name printed, exit 0), and both `static/packs/` and `static/icons/` empty by that section's definition. Attach the record folder to the cutover record. | Access not proved: check the bucket name and your permissions, and run the record again. A listing not complete (see that section; for example `buckets describe` allowed but listing objects denied): run the record again with an account that may list objects; without a complete listing of both prefixes, "Undo" removes only the bundle's keys from the content bucket and stops. A prefix not empty or unknown: stop and find out why; "Undo" step 4 can then only use the one-by-one path. |
| 5 | **Apply on prod.** | the same with `--apply` | Exit 0; `applied: ...`. The files are written first, outside the transaction, then the rows in one transaction. | 1 naming a file: no row was written; fix the cause and run step 5 again (written files are skipped, and its report counts them as already present: expected, as this cutover wrote them). 1 naming the rows: they were rolled back; the same. 8 naming a file: another writer put other bytes, content type or Cache-Control in prod's bucket; stop and find out why. Another load running: wait for it. Connection lost or the process killed: see "When the commit's outcome is unknown". |
| 5a | **Verify, straight after the apply**, before anything else writes to prod. | `node dist/db.js copy-verify --bundle <bundle> --api-base <prod API base> > verify.txt` | Exit 0 and `verify: ok`. Attach `verify.txt` to the cutover record. | Read the `DIFFERS`, `contents DIFFER`, `missing` and `differs` lines; do not go on until each is explained (see "Undo"). |
| 5b | **Restart prod's API** so its start-up work runs on the copied rows. | `cd /mnt/data/stack && sudo docker compose --project-directory . -f compose.yaml --env-file versions.env --env-file /run/cl-cms/stack.env restart api` | `/health/ready` answers 200; the API log has no start-up error. | Read the log; the start-up work never fails the start, so a warning names what to look at. |
| 6 | **Backfill packs** for items older than pack extraction (#50 lists it). | `node dist/db.js backfill-packs --deployment prod --dry-run`, then without `--dry-run` | Exit 0. | See `docs/deploy.md`. |
| 7 | **See what steps 5b and 6 changed.** | `node dist/db.js copy-verify --bundle <bundle> --api-base <prod API base> > verify-after.txt` | Only the changes described below "What steps 5b and 6 change"; usually `verify: ok` again. Attach `verify-after.txt`. | A difference those steps do not explain: stop and find out why. |
| 8 | **Cross-check before Publish**, language by language. | Publish preview, language asset set and app list on test and prod (`docs/content-copy.md`) | Same apps, packs and problems on both. | Stop that language; fix on prod, or leave it out of the first publish. |
| 9 | **Publish** every live language on prod. | Publish page on prod (editor with a session) | A published revision; the index lists every live language. | Publish errors are in `docs/specs/DEVSPEC.md` section 25. |
| 10 | **Offline play** each language, then sign it off (table below). | the offline play checklist in `docs/content-copy.md` | Every item ticked. | Roll back the publish (`POST /api/revisions/<n>/rollback`) if a language is broken. |
| 11 | **Switch authoring to prod**: staff use prod's CMS from now on; test stays frozen or is reset for QA. | message to staff, web app link | Staff can open prod. | |
| 12 | **Invite staff** on prod by hand (users do not move). | Users page on prod | Each person can sign in with the right role. | |
| 13 | **Delete the bundle** (it holds staff emails). | `rm -r` / `gcloud storage rm -r` | Gone. | |

## What steps 5b and 6 change

The verify of step 5a compares prod with the bundle as the load wrote it. Two later steps may change copied rows, so
it runs before them:

- **The API's start-up (5b)** rebuilds the all-development manifest (the `manifests` table, which stays behind, so
  the verify does not see it). It also does whatever start-up work test's API had not done yet: it adopts gameplay
  documents an older release changed (new `app_content_versions` and `app_content_references` rows, `app_contents`
  updated), saves app schemas an older release wrote as new versions, and removes rows whose content or app is gone.
  When test runs the same image and its API restarted after the last edit, there is none of it.
- **The pack backfill (6)** extracts packs and icons for content items that never had them: it writes their files
  under `static/packs/<id>/` and `static/icons/<id>.png` in prod's content bucket and fills the items' `pack_bytes`,
  `pack_file_count`, `icon_bytes` and `icon_sha256`. When test was backfilled already, it skips every item.
  It also extracts again an item whose pack files were copied but whose `static/packs/<id>/manifest.json` is not
  there, which happens when step 2 ran with `--allow-missing` and listed that manifest as missing: the copied files
  are in the way, so the backfill deletes every key the item's ZIP maps to and extracts the ZIP again (its report
  shows `clean`, then `extract`). When the copied files were not exactly the ZIP's (a half-written pack on test),
  their bytes change.

So step 7's verify may show `contents DIFFER` for `content_items` (the backfill) and for `app_contents`,
`app_content_versions`, `app_content_references`, `app_schema_versions` or `apps` (the start-up), and
`file content static/packs/<id>/...: differs` for an item the backfill extracted again, with matching lines in the
API log and the backfill's report. Anything else is a real difference.

## The content bucket record (step 4b)

> **Unconfirmed.** The output and exit codes below are what gcloud is expected to print; nobody has checked them yet
> (see the preparation list). Until they are confirmed and written here, "Undo" step 4 uses the one-by-one path only,
> whatever the record says.

Run on a machine with `gcloud`, signed in as the operator, with `B` set to prod's content bucket (the value of
prod's `GCS_CONTENT_BUCKET`). Each command writes its stdout, its stderr and its exit code to separate files:

```sh
B=<prod content bucket>
R=content-record-$(date -u +%Y%m%dT%H%M%SZ)
(
  mkdir "$R" && cd "$R" || exit 1
  date -u +%Y-%m-%dT%H:%M:%SZ > time.txt
  gcloud storage buckets describe "gs://$B" --format='value(name)' > bucket.out 2> bucket.err; echo $? > bucket.exit
  gcloud storage ls -r "gs://$B/static/packs/**" > packs.out 2> packs.err; echo $? > packs.exit
  gcloud storage ls -r "gs://$B/static/icons/**" > icons.out 2> icons.err; echo $? > icons.exit
)
echo "record in $R"
```

The block runs in a subshell, `( ... )`: if the folder cannot be made, `exit 1` ends only the subshell (nothing is
written, and the shell you typed it in stays open), and your own shell's working folder does not change. Do not add
`set -e`: each `echo $?` must record gcloud's exit code, which is not 0 for an empty prefix.

Save the commands exactly as you ran them, with the bucket name written out, as `commands.txt` in the same folder.
The folder (`time.txt`, `commands.txt` and the nine `.out`, `.err` and `.exit` files) is the record.

- **Access** is proved when `bucket.exit` is `0` and `bucket.out` is exactly one line, the bucket's name. Otherwise
  (a typo, no permission, a network error) the record proves nothing: run it again.
- **A prefix is empty** only when its `.out` file has zero lines **and** its `.err` file is exactly one line,
  gcloud's "matched no objects" message (expected: `ERROR: (gcloud.storage.ls) One or more URLs matched no objects.`
  with exit code 1; unconfirmed). Anything else is **not empty or unknown**: any line in `.out`, any other or any
  further line in `.err` (a 403, a missing bucket, a network error), or no record.
- **A prefix's listing is complete** when access is proved and either its `.exit` file is `0` (its `.out` file then
  lists every key under the prefix) or the prefix is empty by the definition above. Anything else, for example an
  account that may describe the bucket but not list its objects, which leaves `.out` empty with a non-zero exit, is
  not a listing: `packs.out` or `icons.out` then says nothing about what was there.

## Finding the bundle's files already in prod's buckets

The load counts a bundle file already in a bucket with the same bytes as "already present" but does not name it. To
find which, compare the bundle's file list with a listing of each bucket (on a machine with `node` and `gcloud`; the
`gcloud` lines are unconfirmed in the same way as the record above, so check them with it):

```sh
node -e 'for (const f of JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).files) console.log(f.store + " " + f.key)' <bundle>/bundle.json | sort > bundle-keys.txt
{ gcloud storage ls -r 'gs://<prod uploads bucket>/**' | sed 's|^gs://<prod uploads bucket>/|uploads |'
  gcloud storage ls -r 'gs://<prod content bucket>/**' | sed 's|^gs://<prod content bucket>/|content |'; } | sort > bucket-keys.txt
comm -12 bundle-keys.txt bucket-keys.txt > already-present.txt
```

`already-present.txt` lists them as `<store> <key>`; its line count must equal the dry run's "already present".

## When the commit's outcome is unknown

If the connection dropped or the process was killed while step 5 was committing, nobody knows whether the rows were
committed. Do not guess: run the dry run (step 4) again. Its files line counts the files step 5 wrote as already
present; that is expected (the `0 already present` rule is for the first dry run only).

- **Exit 8 naming the tables** (`the target already holds content in ...`): the rows were committed. Go on with step
  5a; the verify tells whether the load is whole.
- **Exit 8 naming files**: another writer put files in prod's buckets. Stop and find out why.
- **Exit 0**: no row was written. Run step 5 again; the files already written are skipped (and counted as already
  present). If it then says another
  copy-load is running, wait for it to end and run the dry run again.

A load never merges into a target that holds rows, so running it again is always safe.

## Undo

To take a load back before prod is used (before step 9), for example when the verify finds a difference nobody can
explain:

1. Stop prod's API (`... stop api`, same compose prefix as step 5b) so nothing writes meanwhile.
2. Empty the moved tables in one statement, as `docs/content-copy.md` lists them (34 tables), for example with
   `psql "$DATABASE_URL" -c 'truncate table languages, graphemes, ..., library_reviews, ..., language_app_overrides, game_manifests, game_manifest_entries, groups, group_manifests'`. Users, sessions, tokens
   and the other tables that stay behind are untouched. Or restore the backup of step 4a.
3. Remove the bundle's files from prod's uploads bucket: the keys are the bundle's `files/uploads/...` paths without
   that prefix (`gcloud storage rm gs://<bucket>/<key>`). There is no record of the uploads bucket before the load:
   this is safe only because the first dry run of step 4 showed `0 already present`, so every such key was written
   by this cutover. If it showed files already present, leave the keys of the `already-present.txt` saved then
   ("Finding the bundle's files already in prod's buckets") and ask the developers before removing anything else.
4. Remove the public files from prod's content bucket. Empty both prefixes whole
   (`gcloud storage rm -r gs://<content bucket>/static/packs gs://<content bucket>/static/icons`) **only when all of
   these hold**: the gcloud output of "The content bucket record" has been confirmed and written into this runbook;
   the step 4b record is in the cutover record and its `bucket.out` names exactly the bucket you are emptying; and
   both prefixes are empty by that section's definition. Then this removes the bundle's public files and those the
   pack backfill (step 6) wrote, and nothing else, since the prefixes were empty before the load and nothing was
   published (`static/v2/` is untouched). Otherwise use the **one-by-one path**, which also relies on the first dry
   run's `0 already present` (as in step 3): remove the bundle's `files/content/...` keys (without that prefix) one
   by one as in step 3, leaving any key in `already-present.txt` and, only when the step 4b record's listing of that
   prefix is complete ("The content bucket record"), any key its `packs.out` or `icons.out` lists. Then, only when
   the record names this bucket and both listings are complete, for each item the backfill's report lists as
   extracted or given an icon, list `gs://<content bucket>/static/packs/<id>/**` and remove each key it prints that
   is not in `packs.out`, and remove `gs://<content bucket>/static/icons/<id>.png` unless `icons.out` lists it.
   Without such a record, remove only the bundle's keys and stop: ask the developers about the backfill's files.
5. Start prod's API (`... start api`): its start-up rebuilds the all-development manifest from the emptied tables.
   Run the dry run (step 4): exit 0 means prod is empty again.

After step 9 (a publish), do not undo: fix forward on prod, or roll back the publish
(`POST /api/revisions/<n>/rollback`).

## Sign-off per language

| Language | Verify line ok | Cross-check ok | Offline play ok (device, app version, date) | Signed off by |
|---|---|---|---|---|
| | | | | |
