# Research: Editor routes (spec 035, CLT-213)

## R1. Where the override routes live

**Decision**: a router in `src/features/language-apps/` (`language-apps.routes.ts`, service `language-apps.overrides.ts`),
mounted at `/api/languages` (signed-in) next to the languages feature's router, as `language-assets` does for
`/:code/assets` (CLT-130). Language codes are parsed with `languageCodeParamsSchema` from `@/features/languages`.

**Why**: the ticket's technical note ("routes in `src/features/language-apps/`, nest or mount separately"); mounting
separately keeps the languages feature unchanged.

## R2. "The last 10 revisions"

**Decision**: the 10 revisions with the highest numbers whatever their state, plus the live revision (highest
`published`) when it is older than those. A revision without recorded files uses nothing. The ids are the `packs[].id`
of every app in each recorded language file (`static/v2/languages/<code>.json`); `index.json` lists no packs.

**Why**: a failed publish can have written some language files before it stopped (spec 032 `PUBLISH_WRITE_FAILED`),
so app users may hold its references; counting only published rows would miss them. Always adding the live revision
means a run of failed publishes never frees the packs app users are on now. Revisions only record files once generated;
a `running` one has none yet (R9).

**Alternatives**: only published revisions (misses partially written failures); all revisions ever (never frees
anything, and reads grow without bound).

**Port**: the revisions feature exports `createRevisionPackReferences(repository)` returning
`{ liveRevision: number | null; live: Set<string>; recent: Set<string> }`. It needs a new repository read,
`findRecent(limit)` (records with files, highest number first). `app.ts` wires it into content-items as the
`packReferences` port, which replaces `listPinnedVersions`.

## R3. Public files: listing by prefix

**Decision**: add `list(prefix): Promise<string[]>` (sorted keys) to `ObjectStore`, implemented by the memory driver
(filter the map), the local driver (walk the folder, skip `.type` sidecars) and the GCS driver
(`bucket.getFiles({ prefix })`, auto-paginated). Deleting a version's public files: delete
`static/packs/<id>/manifest.json` first (the pack then counts as missing for Publish's existence check), then the rest of
the listed keys with bounded concurrency (8, as Publish's checks), then `static/icons/<id>.png`. Every delete is
idempotent; a failure is logged with the key and the outcome is "not all deleted".

**Why**: the ticket's technical note; a listing also finds files that a pack manifest would not name (a manifest that
could not be read).

## R4. Kept public files and who deletes them later

**Decision**: a new table `pending_pack_deletions (item_id text primary key, deleted_by text, deleted_at timestamptz)`
in the content-items feature, with a repository (`add` idempotent, `findAll`, `remove(ids)`), mock and Postgres. A
version is added **before** its row is deleted, whenever a delete happens; it is removed once all its public files are
gone. The superseded clean-up sweeps the pending deletions: one whose id has no content-item row and that no revision in
the last 10 uses gets its public files deleted, and is removed when that succeeds.

**Why**: AC11 says the public files "stay until no revision in the last 10 uses them", which needs a later step that
knows which versions were deleted (their rows are gone). Adding before deleting the row means a crash between the two
never leaves unknown public files; the sweep skips ids that still have a row. Sweeping the bucket for unknown pack
folders instead would also delete the files of an upload that is still extracting (its row is inserted last).

**Migration**: `0029_pending_pack_deletions` with its down (guarded drop). CLT-205 and the unmerged 033 branch may add a
migration too; the second to merge regenerates its own.

## R5. Clean-up rule

**Decision**: a version goes when its status is `development`, it is not among the newest 2 versions of its slot (by
version, then id, the order `pickLiveVersion` uses), and no revision in the last 10 uses it. Production versions stay
until CLT-223 retires the old publishing flow. The manifest pins are no longer read (`listPinnedVersions` is removed
from the content-items deps; the manifests feature keeps its function for CLT-223 to remove). The removed versions'
public files are deleted too (they are unused by definition).

## R6. Delete answers

**Decision**: 204 for a delete, except a forced delete of a version the live revision uses: 200
`{ item, publicFilesKept: true, message }` with the message "… Publish again so app users stop using it; its public
files are kept until no recent revision uses them." Refusal: 409 `VERSION_IS_LIVE`, `details: { liveRevision }`
(`CodedConflictError`). `force` is parsed as `"true" | "false"` (default false); anything else is 400.

## R7. Override rules in one place

**Decision**: a pure function `nextOverride(current, change)` returns the row to store or `null` (delete) — default =
state `on`, title null, sortOrder null — so set-state, set-title and set-order share AC8. The repository stays simple:
`find`, `put` (upsert), `remove`, `putMany` (upserts in one transaction).

## R8. Validation details

- App key: `^[a-z0-9][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)?$` (spec 026 slugs), at most 200 characters.
- Title: string or null; trimmed; at most 200 characters after trimming (the v2 schema has no maximum; 200 is a
  reasonable display limit).
- Order: `{ appKeys: string[] }`, each a valid app key, at most 500 entries.
- Bodies are strict objects (unknown fields → 400), as the other features do.

## R9. Known limits (for Miguel)

- A delete or clean-up racing a publish (review finding, T010): the references are read again after the rows are
  deleted, and public files are kept (left pending) while a publish is running or when any recent revision uses them.
  A publish that starts after the row delete cannot list the version. The remaining edge: a publish running longer
  than the 10-minute stale rule is no longer seen as running.
- Single-version delete does not look at status or manifest pins (old flow); a v1 manifest pinning a deleted version
  is not repaired. CLT-223 removes the old flow.
