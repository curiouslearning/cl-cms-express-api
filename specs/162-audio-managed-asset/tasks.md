# Tasks: Audio as a managed asset (API)

**Input**: [spec.md](spec.md), [plan.md](plan.md). Issue #39. Each task writes its scenarios first and sees them fail, then
implements. One commit per task (constitution VIII), fast mode.

## Phase 1: Storage

- [X] T001 [US1] [US2] `library_audio_versions`, `library_grapheme_audio` and `library_media_drafts.note`
  (`library.schema.ts`), migration `0044_audio-versions` with its backfill, its guarded down and its `docs/migrations.md`
  row; the repository, mock and Postgres under one contract (`library.audio-versions.repository.feature`); a database
  scenario of the backfill; the rollback and script scenarios name the new head; the content copy moves both tables.

## Phase 2: Rules

- [X] T002 [US1] [US2] The audio versions service (upload, record, adopt, list, file) and the targets' `servedAudio`;
  scenarios in `library.audio-versions.service.feature`.
- [X] T003 [US1] [US2] A person's upload, removal and delete go through it, for words, sounds, syllables and sentences
  (`phonics.media.ts`, `library.media.ts`, `src/app.ts`); the suites that said a replaced file leaves the store follow.
- [X] T004 [US3] A draft's accept records a version and keeps the recording served before.

## Phase 3: Routes and tools

- [X] T005 [US1] `GET /api/library/assets/:id/audio-versions` and `GET /api/library/audio-versions/:versionId/file`;
  `docs/openapi.yaml`; scenarios in `library.audio-versions.api.feature`.
- [X] T006 [US1] [US3] The `note` of an upload, a draft and `library_set_audio`; `docs/openapi.yaml`, `docs/mcp-tools.md`.
- [ ] T007 [US4] The registry writer stores a grapheme's audio set with its fingerprint; a snapshot's recordings
  (`GET /api/library/snapshots/:id/assets/:assetId/audio-versions`); `docs/openapi.yaml`.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [ ] T008 DEVSPEC: sections 8.2, 8.3, 13, 14, 28.5, 33; fragment `39-devspec.md`.
- [ ] T009 PRD: R-11, R-14, R-58, new R-60 and its traceability row; fragment `39-prd.md`.
- [ ] T010 TESTSPEC: the new feature files' rows and the changed suites; fragment `39-testspec.md`.
