# Implementation Plan: Tokens can't change app-facing content without a person, the rest of #83 (API)

**Branch**: `083-tokens-and-publish-rest` | **Date**: 2026-12-22 | **Spec**: [spec.md](spec.md) | **Issue**: #83

## Summary

Three token paths close; the fourth (rebuild requests) waits for #45. A token's picture or recording is stored as a
media draft in its own table, `library_media_drafts`, with its file under the asset's own prefix where no public route
looks, until an editor signed in with a session accepts it (one unit of work: the draft's review, the asset's file
fields and the registry entry) or discards it. A token never removes a served file. Schema activation is a person's
act: two session-only routes, no MCP activation tool, no first version saved by a token. Uploads need an editor role.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. Storage: a new
`library_media_drafts` table. No new dependency.

## Constitution Check

- I (feature-driven): drafts live in `src/features/library`; phonics reaches them through a port (`MediaDraftsPort`),
  and the library applies a phonics file through a target port built on phonics' batch writer, both wired in
  `src/app.ts`; no feature imports another's internals. Pass.
- III (tests first): each part starts with the scenario that shows a token changing what is served today, seen
  failing. Each rule once at the lowest layer: storage in the repository contract (mock and Postgres), the draft rules
  in a service feature, the wiring (routes, access, roles, one per error type) in API scenarios, the tools by one
  scenario each. Pass.
- IV: Zod for params; errors as `AppError` subclasses (`ForbiddenError`, `ConflictError`, `NotFoundError`,
  `UnsupportedMediaTypeError`); no new error code. Pass.
- V: one migration, expand only (a new table), with its guarded down; the previous image never reads it. Pass.
- VII: no new abstraction beyond the two ports the feature boundary needs. Pass.

## Design

### Data (`library.schema.ts`, migration `0042_library-media-drafts`)

`library_media_drafts`: `id`, `asset_id`, `asset_type` (`grapheme` | `word` | `syllable` | `sentence`), `field`
(`image` | `audio`), `sound_id?`, `slot` (`<asset>:<field>[:<sound>]`), `language_code`, `object_key`,
`content_type`, `fingerprint`, `bytes`, `status` (`pending` | `superseded` | `discarded` | `accepted`), `created_at`,
`created_by`, `reviewed_by?`, `reviewed_at?`, `seq`. Unique partial index `library_media_drafts_one_pending` on
`slot` where `status = 'pending'`; index on (`asset_id`, `seq`). No foreign keys. Down: drop the table, guarded.
Content copy leaves it behind (`LEFT_BEHIND`).

### Repository (`library.media-drafts.repository.ts` + `.mock.ts` + `.postgres.ts`)

- `insert(draft)`: an earlier pending draft of the same slot becomes `superseded` first, in one write; returns the
  draft and the superseded one (for its file).
- `find(id)`, `listPending(assetIds)` (newest first), `deleteForAsset(assetId, soundId?)` (returns the deleted rows).
- `review(id, status, review, unit)`: `pending` → `accepted` | `discarded` in the caller's unit; `BatchError`
  `not-found` when the draft is not pending (the unit rolls back).

### Service (`library.media-drafts.service.ts`)

- `propose({ assetType, assetId, soundId, field, languageCode, dir, file, type, by })`: stores the file at
  `<dir>/drafts/<id>.<ext>` (its fingerprint and size from the store), inserts the draft, removes a superseded
  draft's file.
- `accept(id, by)`: 404 unknown; 409 not pending; the file must exist and its first bytes match its type (415);
  the target's current file (409 when the asset or sound is gone); then one unit of work: `review(accepted)`,
  `targets[type].apply(unit, draft)` (the asset row's file fields, then its registry facts), `registry.touch`; after
  it, the replaced file is removed (best effort).
- `discard(id, by)`: `review(discarded)` in a unit, then the file is removed.
- `file(id)`: a pending draft's bytes; `pending(assetId)`: the asset's pending drafts.
- `forget(assetId, soundId?)`: an asset's or sound's drafts and files, after its delete.

### Targets (`MediaDraftTarget`, wired in `src/app.ts`)

- Phonics (`phonics.batch.ts`): `setGraphemeImage`, `setSoundAudio`, `setWordAudio` in a unit on the batch writes
  (`updateGraphemes`, new `updateGraphemeSounds`, `updateWords`), then `registryFacts`.
- Library text assets: `updateMany` and `findMany` of the syllables and sentences stores, then their facts.

### Token writes (`phonics.media.ts`, `library.media.ts`)

- Every put takes the caller (`MediaWriter`: email, credential). A non-session caller: after the same checks, the
  file goes to `drafts.propose`; the answer is the draft. A session caller: as today.
- Remove of an existing file and delete of an asset (or sound) with a file: 403 for a non-session caller. After a
  delete, `drafts.forget`.

### Routes and contract

- `PUT` image/audio routes answer 202 `MediaDraft` for a bearer caller.
- `/api/library/media-drafts/:draftId/file` (GET, any), `/accept` and `/discard` (POST, `requireSession()`,
  `requireRole(EDITOR_ROLES)`).
- Library asset detail: `mediaDrafts: MediaDraft[]`.
- `POST /api/apps/:id/schema/versions/:revision/activate` and `POST /api/apps/:id/schema/reload`: `requireSession()`.
- `POST /api/content-items`: `requireRole(EDITOR_ROLES)` before the body is read.
- OpenAPI: the three new operations (`cookieAuth` for accept and discard, `x-roles`), `MediaDraft`, the 202s, the
  detail field, the 403s; the two apps routes `cookieAuth` only; uploads' `x-roles: [admin, user]`.

### MCP

- `library_set_audio`/`library_set_image` say the write is a draft a person accepts in the CMS; the answer lists
  `mediaDrafts`. `library_remove_*`, `library_delete_asset` and `library_remove_grapheme_sound` say a served file is
  never removed by a token. `apps_activate_schema_version` removed (68 tools); `apps_create` without `definition`;
  `apps_save_schema_version` says it never activates and refuses a first version.

## Project Structure

```text
src/features/library/
  library.schema.ts, library.media-drafts.{repository,repository.mock,repository.postgres,service}.ts
  library.media.ts, library.textassets.routes.ts, library.routes.ts, library.read.service.ts, index.ts
  mcp/library.media-tools.ts, mcp/library.tool-schemas.ts, mcp/library.write-tools.ts, mcp/library.sound-tools.ts
  __tests__/library.media-drafts.{repository.feature,repository.contract.ts,repository.steps.ts,repository.db.steps.ts}
  __tests__/library.media-drafts.{service.feature,service.steps.ts,api.feature,api.steps.ts}
src/features/phonics/ phonics.media.ts, phonics.routes.ts, phonics.batch.ts, phonics.repository*.ts, index.ts
src/features/apps/ apps.routes.ts, apps.schema-versions.service.ts, mcp/apps.admin-tools.ts
src/features/content-items/content-items.routes.ts
drizzle/0042_library-media-drafts.sql, drizzle/down/0042_library-media-drafts.sql, drizzle/meta/*
docs/openapi.yaml, docs/mcp-tools.md, docs/migrations.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md, docs/specs/changes/83-*.md
```

## Complexity Tracking

None.
