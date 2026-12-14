# Contract: the copy commands

Run as `npm run db:copy-export -- <flags>` in development, `node dist/db.js copy-export <flags>` in the image. Each
connects to `DATABASE_URL` (or Cloud SQL) and opens the uploads store and the content store exactly as the API and
`backfill-packs` do (`OBJECT_STORE_*`, `GCS_CMS_BUCKET`, `GCS_CONTENT_BUCKET`, ...). The first stdout line is
`db:<command>: done (<database>)`; failures print one line on stderr `db:<command>: <usage|refused|failed>: <reason>`.

## copy-export

`usage: db copy-export --out <dir> [--exclude-language <code>]... [--allow-missing]`

- Reads only. `--out` must not exist or be an empty folder.
- An excluded code that is not a language: exit 2.
- Missing files without `--allow-missing`: exit 1, the missing keys on stdout; the manifest is not written.

## copy-load

`usage: db copy-load --bundle <dir> [--apply] [--deployment <name>]`

Checks, in order, all before any write:

| Check | Exit |
|---|---|
| flags | 2 |
| `bundle.json` valid; every table and file checksum matches | 1 |
| `--deployment` vs the target's marker (`confirmDeployment`) | 5 |
| the target is not the bundle's source deployment | 5 |
| target schema head = bundle's head | 7 |
| every moved table empty on the target | 8 |
| no bundle file present in a target store with a different checksum | 8 |

Without `--apply`: prints `dry run: nothing was written` and the plan; exit 0. With `--apply`: one transaction under
an advisory lock (`cl-cms:copy-load`; held by another run → exit 1); files first, then rows, then counters.

## copy-verify

`usage: db copy-verify --bundle <dir>`

Reads only. Prints the report (data-model.md "Reports"); exit 0 when everything matches, 1 otherwise. A bundle that
fails its checksums: exit 1 before comparing.

## Exit codes

0 done; 1 failed; 2 usage; 5 deployment; 7 schema head; 8 (new) target not empty or a file conflict.
