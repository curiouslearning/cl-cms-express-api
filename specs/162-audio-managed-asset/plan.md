# Implementation Plan: Audio as a managed asset (API)

**Branch**: `39-audio-managed-asset` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md) | **Issue**: #39

## Summary

A new table, `library_audio_versions`, holds one row per recording that was served. The item's own audio columns stay the
pointer to the served file, so reads, projections and public routes do not change. An upload and a draft's accept go
through one service in the library feature: in one unit of work it records the version, points the item's row at the file
and touches the registry. Files get their own keys and are never deleted.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod 4, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency.

## Constitution Check

- I: versions live in `src/features/library`; phonics reaches them through a port wired in `src/app.ts`, as media drafts
  are. The registry port gains one optional field. Pass.
- III: rules in a service feature, storage in a repository contract (mock and Postgres), wiring in API scenarios. Pass.
- IV: Zod for params and the note; `AppError` subclasses; no new error code. Pass.
- V: one expand-only migration (two tables, one nullable column) with its guarded down. Pass.
- VII: no abstraction beyond the port the feature boundary needs. Pass.

## Data (migration `0044_audio-versions`)

- `library_audio_versions`: `id`, `asset_id`, `asset_type`, `sound_id?`, `slot` (the drafts' `<asset>:audio[:<sound>]`),
  `language_code`, `version`, `object_key`, `content_type`, `fingerprint`, `bytes?`, `note?`, `uploaded_at?`,
  `uploaded_by?`, `created_at`. Unique (`slot`, `version`) and (`slot`, `fingerprint`); index on `asset_id`.
- `library_grapheme_audio`: `fingerprint` (PK), `grapheme_id`, `language_code`, `sounds` (json `[{soundId, fingerprint}]`).
- `library_media_drafts.note?`.
- Backfill, in the migration (one `INSERT … SELECT` per table, set-based): rows with a file but no fingerprint first get
  the legacy fingerprint the registry already uses for them, so a later edit of the item does not move it; then each served
  file becomes version 1 (uploader and time from an accepted draft with that key), and each live grapheme with audio
  gets its set under its registry fingerprint.
- Down: guards on both tables and the column. On a deployed database it needs `--allow-data-loss`: keep the schema
  forward. The previous image ignores the new objects, but it writes `audio.<ext>` in place and deletes a file it replaces,
  so a history file can be lost while it runs; the file route then answers 404.
- Content copy: both tables move, after the snapshots; `object_key` is a file column.

## Service (`library.audio-versions.service.ts`)

- Port on each media target: `servedAudio(assetId)`, the recordings its rows serve now, by sound.
- `record(unit, …)`: under the slot's advisory lock, first records the served recording when it has no version (adoption),
  then inserts the next version.
- `upload(target, file, type, by, note)`: stores `<dir>/audio/<versionId>.<ext>`, then one unit: `record`, `target.write`,
  `registry.touch`. A failure removes the new file; a vanished item is 404.
- `adopt(asset)`: records served recordings that have no version. Called before a removal, a delete and a list.
- `list(assetId, showUploader)`, `file(versionId)`, `ofSnapshot(snapshotId, assetId, showUploader)`.
- The media drafts service's accept calls `record` in its unit for audio and no longer removes the earlier recording.

## Routes

`GET /api/library/assets/{id}/audio-versions`, `GET /api/library/audio-versions/{versionId}/file`,
`GET /api/library/snapshots/{id}/assets/{assetId}/audio-versions`: signed-in, every role. The audio `PUT`s take `note`.

## Complexity Tracking

None.
