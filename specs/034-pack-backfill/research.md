# Research: Backfill packs (spec 034)

## R1. Where the command lives

- **Decision**: a `db` command (`backfill-packs`) in `src/shared/db/`, with the work in the content-items feature.
- **Why**: the ticket asks for a script next to `scripts/db.ts` run with the same `tsx` setup; `scripts/db.ts` is that
  entry, and it is the only script built into the image (`vite.config.ts`: `server`, `db`), so the same command runs on
  the VM as `node dist/db.js backfill-packs` in the `migrate` container, which shares the API's environment
  (`cl-cms-infra-tofu/stack/compose.yaml`). `register-library` (spec 019 T025) set this pattern.
- **Rejected**: `scripts/backfill-packs.ts` as its own entry: not in the image without a build change, and it would
  duplicate the database opening, Cloud SQL and failure reporting of `cli.ts`.

## R2. Cleaning a half-written pack without listing

- **Decision**: try `extractPack`; on `PackConflictError` delete the pack's keys computed from the stored ZIP
  (`classifyEntries` → `packFilePath`), then extract once more.
- **Why**: the object store has no listing; adding one to three drivers and the GCS fake for a one-off is more code
  than the problem needs (constitution VII). The item id names exactly one ZIP, which never changes, and the
  classification is the same code that wrote the files, so the computed keys cover every file a half-written pack can
  hold. The manifest key is absent by definition (else the pack is complete). Trying first costs nothing for the normal
  case (no stray files), and the deletes are only issued for packs that need them.
- **Rejected**: deleting the computed keys before every extraction (hundreds of needless deletes per item on GCS);
  treating "already exists with the same MD5" as success (spec 028 R16 deferred it here; it needs a read per file and
  still leaves the "different bytes" case to clean).

## R3. Completeness

- **Decision**: a pack is complete when its manifest exists (ticket AC1); the icon and the row are checked separately.
- **Why**: spec 028 writes the manifest last, so its presence implies the files. Checking the icon and row on their own
  lets a run that stopped between steps be finished without redoing the pack.

## R4. Reading stored files

- **Decision**: `uploads.get(key)` (whole object in memory), written to a temporary file under `os.tmpdir()`, removed
  after the item.
- **Why**: `extractPack` and `storePackIcon` read files (yauzl needs random access); the stores have no streaming read.
  One ZIP at a time, at most 200 MB (upload limit), is fine for a one-off command.

## R5. Exit code and report

- **Decision**: exit 1 when any item failed or is missing a stored file, with the full report on stdout and a one-line
  reason on stderr (`DbCommandError` details, as `register-library` and `rollback` do); exit 0 otherwise.
- **Why**: a missing ZIP will never fix itself; the operator must see it. Each item is independent, so the run goes on.
