# Implementation Plan: Build provenance, first part (API)

**Branch**: `58-build-provenance` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md) | **Issue**: #58

## Summary

What is already kept is reused: snapshots hold every asset's audio fingerprint and never change, and a revision holds its
files and so the versions it shipped. What is lost today is which snapshot matches a Publish, the review states at that
moment, and an upload's checksum and role. Those are stored, in three nullable columns.

## Technical Context

TypeScript 5 strict, Node 22, Express 5, Zod 4, Drizzle; no new dependency. PostgreSQL 16 and the mocks. Jest,
jest-cucumber, `test:db` scenarios of the two features whose repository changes and of the library.

## Constitution Check

Feature folders and ports only (`src/app.ts` wires); expand-only migration with a guarded down; scenarios first; one commit
per task; no new abstraction beyond one service function per feature. Pass, before and after the design.

## Data (migration `0050_build-provenance`)

- `revisions.provenance?` (json): `[{ langCode, snapshotId | null, apps: [{ appId, keys }], assets: [{ key, review: { state,
  changedSince }, recordings: [{ soundId | null, version | null, state, changedSince }] }] }]`. Null: not recorded. Written by
  `finish` with the files, in one update; left out of the heads.
- `content_items.sha256?`, `content_items.uploaded_role?`.

## Design

- **Language assets**: `forList` also answers `uses: [{ appId, keys }]` (never on the route). The port `gameplayApp(engine)`
  gives the schema app of an engine, so a referenced item counts for the games of its engine.
- **Library**: `services.provenance.record(languageCode, keys, by)` takes the snapshot, then reads the language's items, own
  states, recording states and recordings once each. New repository reads: `reviews.currentRecordingsByLanguage` and
  `audioVersions.listByLanguage`.
- **Revisions**: `Producer` answers a `provenance` step that `attempt` runs after the files were found and before the first
  write. `findShipping(itemId, number?)` finds the newest published revision whose files list the version.
- **Content items**: `content-items.provenance.ts` joins the row, the revision (port `shippedIn`), the snapshot's
  fingerprints (port `audioFingerprints`) and the uploader's id (port `userIdOf`); `GET /:id/provenance` and the tool
  `content_items_get_provenance` share it.

## Contract

`GET /api/content-items/{id}/provenance?revision=n&langCode=xx` → 200 `ContentItemProvenance`, 400, 401, 404 (unknown version, or a
revision that does not ship it):
`{ itemId, origin: { kind: 'upload', snapshotId: null, uploadedAt, uploadedBy: { userId | null, role | null } | null, sha256 | null },
published: null | { revision, publishedAt, rollbackOf, live, languages: [{ langCode, apps, record: null | { snapshotId,
assetsTotal, reviewStates, assets: null | [{ key, audioFingerprint, review, recordings }] } }] } }`.
`RevisionWarning.code` gains `PROVENANCE_NOT_RECORDED`, with `langCode`.

## Complexity Tracking

None.
