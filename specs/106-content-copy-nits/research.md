# Research: Content copy review nits

Each nit checked against the code at `6dace15`.

1. **Undo of `static/packs` and `static/icons`** (nit 1). The runbook's precondition says prod's buckets hold no packs
   or icons, but no step records it; `gcloud storage rm -r` of both prefixes is safe only then. Decision: a listing
   before the apply, saved as `content-before.txt`; the undo removes the prefixes whole only when it is empty.
2. **Cache-Control** (nit 2). `gcs-object-store.ts` returns `cacheControl` only when the object has one, so `conflictOf`
   (`existing.cacheControl !== undefined && ...`) accepted a GCS file without it. The memory store keeps it; the local
   store never does. Decision: compare by the target store's configured driver; `local` skips, any other compares with
   missing as none. Alternative rejected: asking the store whether it keeps Cache-Control (a new port member for one
   caller; the `Stores` description already says the driver).
3. **Order** (nit 3). Confirmed as listed in the spec's clarification; `docs/content-copy.md`'s load table was right,
   DEVSPEC 33.1, the `load.ts` header and the doc's export refusal order were not.
4. **Two bases** (nit 4). `urlsOutsideBase` lists every API-made URL not under `<base>/api/`, in every version (review
   of #106), so one flag value can never satisfy URLs under two bases.
5. **`--api-base` against `PUBLIC_API_BASE`** (nit 5). Since the review of #106 a marked target ignores the settings'
   base, so a contradiction between the two goes unnoticed. Both pass `loadPublicApiBase`, so they compare as
   strings.
6. **Backfill** (nit 6). `content-items.backfill.ts` (`needPack` from a missing manifest; `PackConflictError` →
   `deleteKeys(packKeys(...))` → extract again). Confirmed.
7. **Typed links** (nit 7). `visitApiUrls` skips `...Url` values that `data` holds at the same place; they are copied
   unchanged by design (spec 105). Decision: walk `data` of the kept versions for `...Url` strings under the source's
   base and report them as warnings.
