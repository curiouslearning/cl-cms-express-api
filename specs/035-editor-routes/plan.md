# Implementation Plan: Editor routes for app overrides, deleting one pack version, and safe clean-up

**Branch**: `claude/clt-213-editor-routes-5a4022` | **Date**: 2026-11-25 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-213](https://curiouslearning.atlassian.net/browse/CLT-213)

## Summary

- `language-apps` gains write methods on its overrides repository, an overrides service (one pure rule for "a row only
  while it differs from the default") and a router with five routes, mounted at `/api/languages`.
- `revisions` gains `findRecent(limit)` and a helper that turns the live and last 10 revisions into sets of pack ids.
- `content-items` gains `DELETE /:id` (with the live-revision rule and `force`), a pending pack deletions table for
  public files that must stay for a while, and a new clean-up rule (newest 2 per slot, last 10 revisions, no pins).
- The object store gains `list(prefix)` so a version's public pack folder can be deleted whole.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: Express 5, Zod 4, Drizzle ORM (`pg`), `@google-cloud/storage` (existing). No new dependency.

**Storage**: PostgreSQL 16: existing `language_app_overrides` and `revisions`; new `pending_pack_deletions`
(migration `0029_pending_pack_deletions`). Blobs: `Repositories.objects` (private ZIPs and icons) and
`Repositories.contentObjects` (public packs and icons, spec 027).

**Testing**: Jest + jest-cucumber (Gherkin), supertest; repository contracts on the mock (`npm test`) and Postgres
(`npm run test:db`).

**Project Type**: web service (single project).

**Constraints**: the live revision's public files are never deleted by these routes; order writes are atomic.

## Constitution Check

| Principle | Check |
| --- | --- |
| I. Feature-driven | Override routes and service in `language-apps`; delete and clean-up in `content-items`; the revisions read in `revisions`. Cross-feature needs are ports wired in `src/app.ts` (`packReferences`, `languageExists`, the builder). ✅ |
| II. Strict types | Records are `$inferSelect` rows; request inputs are `z.infer`. No `any`. ✅ |
| III. BDD, test-first | Each task writes its `.feature` scenarios first and sees them fail; repository contracts run on mock and Postgres; API scenarios through supertest. ✅ |
| IV. Validated boundaries | Zod for params, query and bodies; errors are `AppError` subclasses (`NotFoundError`, `ValidationError`, `CodedConflictError`). 204 on delete. ✅ |
| V. Typed persistence | New table through Drizzle, generated migration with a guarded down; parameterised queries only. Expand only (a new table). ✅ |
| VI. Green build | Gates on every commit. ✅ |
| VII. Simplicity | No new dependency, no module state; deps by factory. The pending table is the smallest store that makes AC11's "until" work (research R4). ✅ |
| VIII. Atomic commits | 8 task commits, each green on its own. ✅ |

## Project Structure

```text
src/shared/storage/object-store.ts, gcs-object-store.ts      # list(prefix)
test/support/fake-gcs-bucket.ts                               # getFiles({ prefix })
src/features/revisions/
  revisions.repository(.mock|.postgres).ts                    # findRecent
  revisions.references.ts                                     # createRevisionPackReferences
src/features/language-apps/
  language-apps.repository(.mock|.postgres).ts                # find, put, remove, putMany
  language-apps.overrides.ts                                  # service + nextOverride
  language-apps.validation.ts, language-apps.routes.ts, index.ts (languageAppsModule)
src/features/content-items/
  content-items.pending.schema/repository(.mock|.postgres).ts # pending pack deletions
  content-items.public-files.ts                               # deletePublicFiles
  content-items.service.ts, content-items.routes.ts, content-items.validation.ts, index.ts
src/app.ts, src/shared/data/repositories.ts, src/shared/db/schema.ts
drizzle/0029_pending_pack_deletions.sql, drizzle/down/0029_pending_pack_deletions.sql
docs/openapi.yaml
```

## Complexity Tracking

| Item | Why | Simpler alternative rejected because |
| --- | --- | --- |
| New table `pending_pack_deletions` | AC11: public files of a deleted version stay until no recent revision uses them; something must remember them once the row is gone | Sweeping the bucket for unknown pack folders would also delete an upload that is still extracting (its row is inserted last) |
| `ObjectStore.list` | Delete a pack's public folder whole (ticket technical note) | Reading the pack manifest misses files it does not list |
