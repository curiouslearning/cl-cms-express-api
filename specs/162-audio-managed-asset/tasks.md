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
- [X] T007 [US4] The registry writer stores a grapheme's audio set with its fingerprint; a snapshot's recordings
  (`GET /api/library/snapshots/:id/assets/:assetId/audio-versions`); `docs/openapi.yaml`.

## Phase 4: Living documents (fragments in `docs/specs/changes/`)

- [X] T008 DEVSPEC: sections 8.2, 8.3, 13, 14, 28.5, 33; fragment `39-devspec.md`.
- [X] T009 PRD: R-11, R-14, R-58, new R-60 and its traceability row; fragment `39-prd.md`.
- [X] T010 TESTSPEC: the new feature files' rows and the changed suites; fragment `39-testspec.md`.

## Phase 5: Review of the branch

- [X] T011 What a letter's audio fingerprint is made of is kept when a recording nothing recorded is settled, and before a snapshot (M1).
- [ ] T012 The content copy export skips and reports recordings of a language that no longer exists (M2).
- [ ] T013 A missing file of an earlier recording is a warning of export and verify, a missing served file a refusal (M3).
- [ ] T014 An upload that failed deletes its file only when nothing points to it (M4).
- [ ] T015 `current` and the file answers follow what the slot serves, not the highest number (L1).
- [ ] T016 One id names the version and its file (L2).
- [ ] T017 A served recording that an accepted draft named keeps the draft's sender, time and note (L3).
- [ ] T018 A note on a UI text's recording is refused (L4).
- [ ] T019 A snapshot's recordings answer names the sounds whose recording was not kept (L5).
- [ ] T020 The Feed the Monster seed writes a new file, never `audio.mp3` in place (L6).
- [ ] T021 A letter's recordings are listed in the order of its sounds (W3).
- [ ] T022 A language that has recordings cannot be deleted (M2, the owner's decision of 28 December 2026).
- [ ] T023 "Merging up" says everything the second branch to merge has to do (L7).
- [ ] T024 DEVSPEC and `docs/content-copy.md`: the review's changes and the `library_remove_grapheme_sound` row (L8).
- [ ] T025 PRD: R-60 says recordings are never deleted and that a language with recordings cannot be deleted.
- [ ] T026 TESTSPEC: the review's scenarios and counts.
