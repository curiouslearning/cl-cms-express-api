# Copying content between environments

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
>   `docs/prod-cutover-runbook.md`.
>
> The tools stay limited to trials until the fixes have passed a trial into throwaway databases and buckets and the
> review of Git Issue #105 accepts them; then this notice is removed.

Spec 084 (Git Issue #84, requirement R-50). A **recipe, not a sync**: export one environment's content into a
**bundle**, load the bundle into an **empty** environment (a dry run first), then **verify** the target against the
bundle. It is built for the move from test to prod at cutover (see `docs/prod-cutover-runbook.md`) and works between
any two environments running the same image.

The commands are db commands, like `backfill-packs`: `npm run db:copy-export -- <flags>` in development and
`node dist/db.js copy-export <flags>` in the image. Each connects to `DATABASE_URL` (or the Cloud SQL settings) and
opens the private uploads store and the public content store from the same settings as the API (`OBJECT_STORE_*`,
`GCS_CMS_BUCKET`, `GCS_CONTENT_BUCKET`, ...). Check those settings before every run: they decide which database and
buckets are read or written.

## What moves and what stays

The list is in `src/shared/db/copy/copy-plan.ts`; a test fails when a table is added to the schema without being put
in one of its two lists.

| Moves | Tables |
|---|---|
| Languages | `languages` |
| Language library | `graphemes`, `phonemes`, `grapheme_sounds`, `words`, `word_segments`, `syllables`, `sentences`, `ui_texts`, `library_assets`, `library_snapshots`, `library_snapshot_items`, `library_audio_versions`, `library_grapheme_audio` (every recording that was served, #39, so a moved snapshot still leads to its recordings), `library_reviews` (their review history, #40) |
| Engines and books | `engine_slugs`, `core_slugs`, `engines`, `cores` |
| Requirement lists | `engine_requirement_versions`, `requirement_activations` (no language: they belong to engines and books; the copied order keeps each engine's and book's active version) |
| Game files | `content_items`, `content_item_versions` |
| Apps, schemas, gameplay data | `apps`, `app_schema_versions`, `app_schema_activations`, `app_contents`, `app_content_versions`, `app_content_references` |
| Each language's app list | `language_app_overrides` |
| Manifests (#121) | `game_manifests`, `game_manifest_entries` (every purpose, with the versions they pin; the target's start-up makes none for a language that already has its language manifest) |
| Groups (#65) | `groups` (closed ones too, so their codes stay taken), `group_manifests` (what a group lists for an excluded language stays behind; the group moves) |

Files that move: every uploads-store file a moved row points to (letter pictures, recordings, earlier recordings too, uploaded ZIPs, language
pack icons), and for each moved content item its public pack (`static/packs/<id>/`) and public icon
(`static/icons/<id>.png`). Published language files and the index (`static/v2/`) do not move: Publish on the target
writes them.

Stays behind: `users` (staff are invited by hand), `sessions`, `mcp_tokens`, `mcp_oauth_*`, `upload_claims`,
`pending_pack_deletions`, `app_schema_proposals` (schemas uploaded games proposed; an admin saves them on each environment), `previews`, `revisions` (the target publishes its own), `audit_entries` (each database keeps its own log of Publish and rollback),
`review_assignments` and `review_assignment_checks` (#62: they name people, who are not copied; the review states they set move),
`publishing_state` and `manifests` (old model), and `game_manifest_steps` (each database records its own start-up steps).

QA data: test has no marker for it. Name each QA language with `--exclude-language <code>`; the language and every
row and file that belongs to it (its library, gameplay documents, packs, app overrides) stay behind.

A language that has recordings cannot be deleted (R-60), so a QA language that was recorded still exists after its
items are deleted, and `--exclude-language` names it as any other.

Recordings of a language that no longer exists (deleted by an image from before that rule) stay behind
too, with their files: the export prints `skipped: <table>: <n> row(s) of the language <code>, which no longer exists`.

"Who" columns (uploaded by, created by, approved by) move as they are: they are history. So a bundle holds staff
emails: keep it private (the operator's machine or a private bucket) and delete it after the cutover. It holds no
tokens, sessions or passwords.

## The bundle

A folder:

- `bundle.json`: format `cl-cms-content-bundle` version 2 (a version 1 bundle from an older image is refused: export
  again), when and from which deployment and schema head it was exported, the excluded languages, each table's row
  count, SHA-256 and row digest (each row's JSON with its keys sorted, the rows sorted, SHA-256 of them), each file's
  store, key, size, content type and SHA-256, and the files the export could not find (served ones only with `--allow-missing`). Written last: a folder without
  it is an export that did not finish.
- `tables/<table>.json`: the table's rows as a JSON array.
- `files/uploads/<key>` and `files/content/<key>`: the media files under their store keys.

Copy the folder whole between machines (for example `gcloud storage cp -r`). The load and the verify check every
checksum before doing anything else.

## The API base in gameplay documents

A gameplay document version stores, next to what the editor wrote (`data`), a **resolved** form in which each library
reference is replaced by the referenced item; its `...Url` values (audio, pictures) are absolute,
`<base>/api/...`, with the API base the source's API ran with (`PUBLIC_API_BASE`, or the request's address when it is
unset). The copy finds the URLs the API made by comparing the two forms, in every version: a `...Url` in the resolved
form that `data` does not hold at the same place. Links the editor wrote are left alone. Each command takes the base
from `--api-base <url>`, or from `PUBLIC_API_BASE` in its settings:

- the export records the source's base in `bundle.json` and stops (exit 1, listing them) when a URL the API made does
  not start with `<base>/api/`, or (exit 2) when documents hold such URLs and no base is known;
- the load replaces the source's base with the target's at the start of those URLs, and nowhere else; with equal
  bases every row is written as it is in the bundle. It needs the target's base (exit 2) when the bundle holds such
  URLs, and prints `api base: <source> -> <target>, <n> resolved document(s) rebased` (or `..., unchanged`);
- the verify expects the documents as the load wrote them, so give it the target's base too.

On a **marked** target the load and the verify take the target's base from `--api-base` only (`PUBLIC_API_BASE` is
not used in its place; exit 2 names the flag), and a base equal to the bundle's source base is refused (exit 5) when
the bundle came from another deployment. An unmarked target (a trial) may take it from `PUBLIC_API_BASE`. On any
target, an `--api-base` that is not the target's `PUBLIC_API_BASE`, when that is set, is refused (exit 5, naming
both): the documents would point at a base the target's API does not serve, or its settings are wrong. Settle which
is right before running again.

Both refusals compare bases as URLs: the scheme and host in any case, the scheme's default port (`:443` for
`https`, `:80` for `http`) written or not, and trailing `/` removed, are the same base; the path keeps its case, and
`http` and `https` are different bases, except in the refusal of the source's base, which refuses the source's
host, port and path under either scheme. So `https://TEST.example.org:443/` and `http://test.example.org` are both
refused as test's base `https://test.example.org`.

The base written is the one the target's API writes. When `PUBLIC_API_BASE` is set, the load and the verify write
and expect its spelling, whatever spelling `--api-base` used (`--api-base https://PROD.example.org` with
`PUBLIC_API_BASE=https://prod.example.org` writes `https://prod.example.org`), so a load and a verify typed
differently agree. Without `PUBLIC_API_BASE`, `--api-base` is written as given (trailing `/` removed).
`--api-base` follows `PUBLIC_API_BASE`'s rules: an absolute http(s) URL with no query, fragment, user name or
password; anything else is a usage error (exit 2) with the flags, and the message shows a user name and password as
`***`, so they reach neither a document nor a report. The rewrite itself is exact: the URLs the API made start with
its base byte for byte (the export checks it).

**Links the editor typed** under the source's base (a `...Url` value in a document's `data` that is the base or
starts with it, for example a link to a test page) are copied unchanged: the copy cannot tell whether the editor
meant the source. The export lists each one as a warning line,
`warning: typed link under the source's API base, copied unchanged: <version> <path>: <url>`, counts them on its
last line (`..., <n> earlier recording(s) missing, <n> missing, <n> typed link warning(s)`), and still exits 0.

What the scan covers: the string value of every key ending in `Url`, at any depth, in the `data` of every gameplay
document version the bundle keeps (excluded languages left out). A value is under the base when, compared as URLs,
it is the base or the base followed by `/`, `?` or `#`: the host in any case and the scheme's default port written
or not (`https://TEST.example.org:443/x` is under `https://test.example.org`). What it does not cover, so check by
hand if they matter: a link with the other scheme (`http://` when the base is `https://`), keys that do not end in
`Url` (for example `link` or `href`), a link inside a longer text (a sentence or HTML in a `text` value), values
that do not parse as URLs, the resolved documents' API-made URLs (the load rewrites those), and every other table
(`app_contents.data` mirrors the version in force, so its links are the version's).
For each listed link, decide whether it should point at the target. If it should, have an editor change it on the
target after the load and before Publish (or on the source before the export); if it should keep pointing at the
source, leave it. Keep the list with the cutover record, with the decision for each link.

The reference fingerprints are computed without a base, so they do not change.

## copy-export

`db copy-export --out <dir> [--exclude-language <code>]... [--allow-missing] [--api-base <url>]`

Reads only. It reads the schema head, the deployment marker and every moved table in one read-only, repeatable-read
transaction (one snapshot, timestamps in UTC), then the files. Refuses, in this order, an `--out` folder that is not
empty (2), a schema that is not at this image's head (6 or 7, read inside the snapshot), and an excluded code that is
not a language (2). A file that a moved row points to but the store does not have stops the
export (1) and lists it, unless `--allow-missing`; then the bundle lists it and the verify report shows it. An item
whose row says its pack is extracted but whose `manifest.json` is gone counts as missing. A recording an item served before (`library_audio_versions`, #39) and
serves no longer is different: the image before versions removed or wrote over replaced files, so its missing file is a
`warning: earlier recording missing: <store> <key>` line, listed in the bundle, and the export goes on. Typed links under the
source's API base are listed as `warning:` lines before the last line (see "The API base in gameplay documents");
they do not change the exit code.

## copy-load

`db copy-load --bundle <dir> [--apply] [--deployment <name>] [--uploads-bucket <name>] [--content-bucket <name>] [--api-base <url>]`

**A dry run unless `--apply`.** Before writing anything it checks, in this order:

| Check | Exit |
|---|---|
| flags, `--api-base` included (an absolute http(s) URL without query, fragment, user name or password) | 2 |
| `--deployment` names the target's marker (a marked database needs it; an unmarked one refuses it, and the message asks whether it is the right database or not migrated yet, since `migrate` writes the marker) | 5 |
| the settings load: the content store settings, then `PUBLIC_API_BASE` (an invalid value stops the load here, `Invalid environment configuration`, even when `--api-base` is given; the database and uploads store settings load earlier, before the flags) | 1 |
| the target's schema is at this image's head | 6, 7 |
| `bundle.json` valid, every table and file checksum matches | 1 |
| the target is not the deployment the bundle came from | 5 |
| the stores are the ones meant for the target: a marked database (a deployment) may not use the `local` driver, and no target may use it for a store the bundle's source kept in GCS (so a production database migrated without `CMS_DEPLOYMENT` is still protected; a local-to-local trial still works); with the `gcs` driver `--uploads-bucket` and `--content-bucket` must be given and equal `GCS_CMS_BUCKET` and `GCS_CONTENT_BUCKET`; with `local` they are refused; neither bucket may be one the bundle came from | 5 |
| `--api-base` is the target's `PUBLIC_API_BASE` when that is set; the target's API base is not the source deployment's, under either scheme | 5 |
| the bundle records the source's API base when its gameplay documents hold resolved URLs (if not, export again) | 1 |
| the target's API base is known when the bundle's gameplay documents hold resolved URLs: `--api-base` on a marked target, `--api-base` or `PUBLIC_API_BASE` on an unmarked one | 2 |
| the target's head is the bundle's | 7 |
| every moved table on the target is empty | 8 |
| no bundle file is in a target store with other bytes, another content type, or another Cache-Control (compared on every driver but `local`, which does not keep it; a file with no Cache-Control counts as none, so in a GCS bucket a public file without `public, max-age=31536000, immutable` is a conflict) | 8 |

The dry run stops there and prints what it would write. `--apply` then:

1. writes the files that are not there yet, **before and outside any database transaction**, create-only (public files
   with `public, max-age=31536000, immutable`). A file another writer put meanwhile with the same bytes, content type
   and Cache-Control (by the same rule as above) counts as present; any other file stops the load (8). A failed file write stops the load (1): no row is written, the files
   already written stay and are listed, and a new load skips them;
2. runs one transaction holding an advisory lock (a second load is refused, exit 1): it checks again that the target
   is empty, inserts the rows (gameplay documents with their API base replaced), and moves the `seq` counters past the
   copied rows. A failure rolls every row back (1) and lists the files written; they stay, and a new load skips them.

**When the commit's outcome is unknown** (the connection dropped while committing, or the process was killed): run
the dry run again. Exit 8 naming the tables (`the target already holds content in ...`) means the rows were committed:
run `copy-verify`. Exit 8 naming files means another writer put files in the target's buckets: stop and find out why.
Exit 0 means nothing was written: run `--apply` again; if it then says another copy-load is running, wait and run the
dry run again. A load never merges into a target that holds rows, so running it again is always safe.

## copy-verify (the verify report)

`db copy-verify --bundle <dir> [--api-base <url>]`

Reads only. Run it straight after the load: the API's start-up and the pack backfill may change copied rows
afterwards (the runbook, "What steps 5b and 6 change"). Prints, one line each:

- `uploads store: gcs bucket <name>|local folder <dir>` and `content store: ...`: the stores it compared (the export
  and the load print the same two lines);
- `table <name>: bundle <n>, target <n>, ok|DIFFERS|contents DIFFER` for every moved table: `DIFFERS` when the
  counts differ, `contents DIFFER` when they agree but the target's row digest is not the bundle's (a value changed);
- `language <code>: bundle <n>, target <n>, ok|DIFFERS`: rows that belong to the language, over all its tables
  (`(none)` for engines, apps and other rows of no language);
- `file <store> <key>: missing|differs` for each bundle file the target does not have with the same bytes, then
  `files: <n> ok, <n> missing, <n> differ`;
- `missing in the bundle: <store> <key> (<table>)` for each file the export could not find; an earlier recording's
  is `warning: earlier recording missing in the bundle: <store> <key>` and is no difference;
- the summary `verify: ok` or `verify: <n> difference(s)`.

It exits 0 only when there is no difference. Save the output (`> verify.txt`) with the cutover record.

## The cross-check before Publish

The verify report proves the copy is complete. Before publishing a language on the target, check that the target
would publish what test publishes, language by language, signed in as an editor on each:

1. **Publish preview** (`GET /api/revisions/preview`, the Publish page's preview): the language's apps, their packs
   and the problems that keep apps out must be the same on the target as on test. A difference that is not explained
   by a QA language left behind is a stop.
2. **Language asset set** (`GET /api/languages/<code>/assets`, the Requirements page): the same apps and statuses on
   both. The check is informational (R-28): note any app that fails it on both, and do not block on it.
3. The **app list** (Languages, Apps tab): same apps, order, titles and hidden apps.

## Offline play checklist

For each language, on a phone, after Publish on the target and before signing the language off:

- [ ] Install the app build that reads the target's content (or point a test build at the target's
      `CONTENT_PUBLIC_BASE_URL`) and open it online once.
- [ ] The language appears in the language list, with its English and native names.
- [ ] Every visible app of the language appears, with its icon and title, in the target's order.
- [ ] Download each app's content; the download finishes without an error.
- [ ] Turn on airplane mode, close and reopen the app.
- [ ] Open each app: it starts, shows its first level, and plays sound.
- [ ] Play one level per app to the end; letters, pictures and recordings appear and play.
- [ ] Back online, nothing is downloaded again that was already there (the files are immutable).
- [ ] Note the device, app version and date in the sign-off table of the runbook.
