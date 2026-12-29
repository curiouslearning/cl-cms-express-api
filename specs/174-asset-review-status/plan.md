# Implementation Plan: Asset-level review status (API part)

**Branch**: `40-asset-review-status` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md) | **Issue**: #40

## Summary

One append-only table, `library_reviews`, holds every review entry of an asset or of one of its recording versions. The
state is the newest entry that set one; with none it is Not reviewed. So there is nothing to backfill, a new recording
version starts at Not reviewed by itself, and the history and the state cannot disagree. A small service in the library
feature holds the rules; REST, MCP, the library list and the recordings list read it.

## Technical Context

**Language/Version**: TypeScript 5 strict, Node 22. **Dependencies**: Express 5, Zod 4, Drizzle; none added.
**Storage**: PostgreSQL 16, one new table (migration `0046_asset-reviews`) and its mock. **Testing**: Jest and
jest-cucumber, `test:db`. **Scale**: a language has up to a few thousand assets; a list reads the states of its language
once, as it does the pending drafts.

## Constitution Check

- I: everything is in `src/features/library`; no port to another feature is new. Pass.
- II, IV: record type from the schema, input from Zod; `AppError` subclasses; no new error code. Pass.
- III: rules in a service feature, storage in a repository contract (mock and Postgres), wiring in the API and MCP
  features. Pass.
- V: expand-only migration, guarded down in the same commit; the previous image never reads the table. Pass.
- VII: no abstraction beyond the repository and service every part of this feature has. Pass.
- VIII: one commit per task. Checked again after the design: no change.

## Research (decisions)

- **State derived from the history, not stored on the asset.** Alternative: a column on `library_assets` and
  `library_audio_versions`: two writes to keep in step, and audio version rows are only ever added (R-60).
- **"Changed since the review"**: an entry on an asset keeps the registry's `content_fingerprint` of that moment; the read
  compares it with the current one. The fingerprint cannot be worked out later, so it is stored from the start.
- **A token's rule is checked in the write**: entries of one target are written one after the other (advisory lock on
  Postgres), and the write refuses when the state it finds is a person's finding. A check before the write would race.
- **Who sees the author**: the rule of snapshots and recordings (`hasRole(EDITOR_ROLES)`; `mayCall(ctx, 'edit')`).
- **Reviewers (#61)**: the service takes a person and a target and assumes no role; `/api/library` refuses reviewers. When
  they are switched on, a route under `/api/review` checks the asset's language with that feature's `requireLanguage`
  and calls the same service. Nothing is built for it now.

## Data (migration `0046_asset-reviews`)

`library_reviews`: `id`, `asset_id`, `language_code`, `audio_version_id?` (null: the asset itself), `state?` (null: a
comment only), `comment?`, `content_fingerprint?` (an asset's), `via` (`session` | `bearer`), `created_at`, `created_by`
(email), `seq` (insertion order). Indexes on `asset_id` and `language_code`. Rows are only added; a language's go with it.
The content copy moves the table after the audio versions, as history.

## Contract

- `POST /api/library/assets/{id}/reviews`, `POST /api/library/audio-versions/{versionId}/reviews`: editor roles; body
  `{ state?, comment? }`; 201 `AssetReview`; 400, 403, 404.
- `GET /api/library/assets/{id}/reviews`: any staff; 200 `AssetReview[]`, newest first; 400, 404.
- `AssetReview`: `id`, `assetId`, `audioVersionId`, `state`, `comment`, `via`, `createdAt`, `createdBy` (editors only).
- `LibraryAssetSummary.review`: `{ state, reviewedAt, changedSince }`, null for a UI text. `AudioVersion.review`:
  `{ state, reviewedAt }`. `GET /api/library/assets?review=<state>`.
- MCP: `library_list_reviews` (read), `library_add_review` (edit), `review` in `library_list_assets`.

## Project Structure

```text
src/features/library/
  library.reviews.repository.ts, .mock.ts, .postgres.ts   # new
  library.reviews.service.ts                              # new
  mcp/library.review-tools.ts                             # new
  __tests__/library.reviews.{repository,service,api,mcp}.*
  library.{schema,types,validation,routes,read.service,audio-versions.service}.ts, index.ts
src/shared/data/repositories.ts, src/shared/db/{schema,copy/copy-plan}.ts, src/app.ts
drizzle/0046_asset-reviews.sql, drizzle/down/, docs/{openapi.yaml,migrations.md,content-copy.md,mcp-tools.md}
```

Research, data model and contract are sections of this plan, as in the folders since #143, not files of their own.

## Complexity Tracking

None.
