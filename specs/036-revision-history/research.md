# Research: Publish preview, revision history and rollback (spec 036)

## R1. Sharing the publish path (ticket technical note)

**Decision**: `run(startedBy, rollbackOf, produce)` in the service owns: `repository.start` (409 `PUBLISH_RUNNING`),
`produce(number, startedAt) → { files, summary, warnings }`, the existence check (`MISSING_FILES`, 503
`STORAGE_UNAVAILABLE`), `writeFiles` (fence, language files, fence, index), the purge (`CDN_PURGE_FAILED` warning) and
recording (`finish`, or `fail` with the error and whatever files/summary `produce` reported). Publish's `produce`
loads the snapshot, generates and refuses an empty index (`NOTHING_TO_PUBLISH`). Rollback's `produce` restamps the
target's files.
**Why**: the ticket asks that "the publish step take the files to write as input"; everything after producing the files
is identical, including what is recorded on failure.

## R2. Restamping a rollback (I3, I13)

**Decision**: each stored file's JSON is copied with `revision` replaced in place (object spread keeps key order) and
`index.json`'s `publishedAt` set to the new start time; each is checked with the spec 026 validator; bytes are
`JSON.stringify` of the result, as the generator writes them. Summary is recomputed from the index.
**Alternatives**: writing the stored bytes unchanged (devices would see an older revision number and may ignore it).

## R3. Diff (I5–I8)

**Decision**: a pure `diffRevisionFiles(before, after)` on parsed JSON: languages from the two indexes, apps from the
language files keyed by `id`. Per app: title, packs by kind (id), other fields compared as JSON (`url`, `orientation`,
`userType`, `cacheable`, `icon`, `engine`, `book`). Per language: index fields (`name`, `nativeName`, `englishName`,
`script`, `direction`) and `assets`; order compares the sequence of app ids present in both. `revision` and
`publishedAt` are ignored. Drop reasons and pack versions are filled by the service from the snapshot and the
`packVersion` port. Output sorted by language code; apps in the new file's order, dropped apps after, in old order.

## R4. Paging

**Decision**: `findPage({ limit, offset }) → { rows: RevisionHead[]; total }`, highest number first; Postgres uses
`count(*)` and `order by number desc limit/offset`. Same `limit`/`offset` rules as the library lists.

## R5. Role for the JSON (I1)

**Decision**: the route checks `hasRole(user, ADMIN_ROLES)` when `include=json`; otherwise `403 FORBIDDEN` with the
role message. The operation's `x-roles` stays all three roles (the role guard of the route); its description says the
JSON is admin-only.

## R6. Rollback guard order

**Decision**: `requireSession()` → `requireRole(EDITOR_ROLES)` → params parse → service (`findByNumber` 404, state 409,
live 409, start 409). Same router-level guard objects as publish, so the contract test derives `cookieAuth` and
`x-roles [admin, user]` for it.

## R7. Migration

**Decision**: `npm run db:generate -- --name revision_rollback_of` → `ALTER TABLE "revisions" ADD COLUMN "rollback_of"
integer;`. Down: `-- guard: column revisions.rollback_of` + `ALTER TABLE "revisions" DROP COLUMN "rollback_of";`.
Expand only: the CLT-209 image ignores the column.
