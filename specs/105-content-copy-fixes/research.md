# Research: Content copy fixes (Git Issue #105)

Each finding was checked in the code at `7579bca` before deciding.

## R1 (a) API base in resolved documents

- Seen: `withBase` (`src/features/apps/apps.references.ts`) puts the base in front of every `…Url` value starting with
  `/` inside each projection, and `resolveReferences` stores the result as `app_content_versions.resolved`; the public
  endpoint serves `resolved ?? data` (`apps.content-versions.ts`). The base is `PUBLIC_API_BASE` or the request's
  origin (`publicBaseOf`). Fingerprints are computed with an empty base.
- Decision: rewrite on load. The export records the source base (`--api-base`, else `PUBLIC_API_BASE`) and checks
  every non-empty `…Url` string inside each reference subtree (paths from `app_content_references` of that version)
  starts with `<base>/`. The load replaces the prefix with the target base in the same places only. Equal bases: rows
  untouched (the same object is passed through).
- Alternatives: re-resolve on the target with the apps projector (needs the apps feature's internals in shared code,
  can change documents when the library differs, not byte-stable); rewrite every string in the document (would touch
  authored values).

## R2 (b) Stores

- Seen: `OBJECT_STORE_DRIVER` defaults to `local`; `cli.ts` opens the uploads store from `loadObjectStoreConfig` and
  the copy opens the content store from `loadContentStoreConfig`; no report names them; `docs/deploy.md` keeps every
  deployment's files in GCS.
- Decision: the commands get the two store configs (`storesOf(env)`), describe them as `{ driver, name }`, and the load
  refuses (exit 5): local driver on a marked target; gcs without `--uploads-bucket`/`--content-bucket` equal to the
  configuration; bucket flags with the local driver; target buckets equal to the bundle's source buckets.
- Alternatives: compare the bucket names with a naming convention (`*-prod-*`; not a rule anywhere); a config file
  mapping markers to buckets (new configuration surface for a one-off move).

## R3 (c) Requirement lists

- Seen: `requirements.schema.ts`: text ids, `engine_slug`/`core_slug` scopes, `version_id`, identity `seq` on
  activations; the active version is the latest activation (time, then `seq`). Rules name asset types and keys, never a
  language or a row id.
- Decision: move both tables (no language, no files), after `cores`. `overriding system value` keeps `seq`, so the
  activation order holds.

## R4 (d) Digest

- Decision: `digest = sha256(rows.map(canonicalJson).sort().join('\n'))`, with canonical JSON = keys sorted at every
  level. Recorded per table at export; recomputed on the target in the verify. Copy reads set `time zone 'UTC'` so
  timestamps serialise alike on both sides.

## R5 (f) Files outside the transaction

- Decision: files first, create-only (`ifAbsent`); an `ObjectExistsError` re-reads the object (same SHA-256: present;
  other: exit 8, no row written). Then the row transaction (lock, empty check, inserts, counters). The error of a failed
  transaction lists the written files and explains the unknown-commit check (re-run the dry run: 8 = committed, 0 = not).

## R6 (g) Snapshot

- Decision: `CopyTables.snapshot(work)`: Postgres `db.transaction(..., { isolationLevel: 'repeatable read',
  accessMode: 'read only' })` with `set local time zone 'UTC'`; the export reads every table through it; files are read
  after it closes (rows in memory), so no transaction waits on the object store.

## R7 (e) Postgres test without local Postgres

- Decision: rows inserted with Drizzle's typed `insert(table).values(...)` so the compiler checks each column; a step
  asserts all 27 moved tables hold rows; the end-to-end scenario runs the three commands between two scratch databases
  marked `test` and `prod`, with memory stores and gcs store descriptions.

## R8 (h) Runbook

- Decision: the VM's `docker compose ... run --rm` with `-v <host bundle dir>:/bundle` (the bundle on the host, so a
  removed container keeps it), restart of the `api` service after the load, a database backup before the apply, the
  undo (stop API, `truncate` the moved tables in one statement, remove the bundle's keys from the buckets, start API),
  and the unknown-commit procedure.
