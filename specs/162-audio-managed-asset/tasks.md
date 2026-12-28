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
- [X] T012 The content copy export skips and reports recordings of a language that no longer exists (M2).
- [X] T013 A missing file of an earlier recording is a warning of export and verify, a missing served file a refusal (M3).
- [X] T014 An upload that failed deletes its file only when nothing points to it (M4).
- [X] T015 `current` and the file answers follow what the slot serves, not the highest number (L1).
- [X] T016 One id names the version and its file (L2).
- [X] T017 A served recording that an accepted draft named keeps the draft's sender, time and note (L3).
- [X] T018 A note on a UI text's recording is refused (L4).
- [X] T019 A snapshot's recordings answer names the sounds whose recording was not kept (L5).
- [X] T020 The Feed the Monster seed writes a new file, never `audio.mp3` in place (L6).
- [X] T021 A letter's recordings are listed in the order of its sounds (W3).
- [X] T022 A language that has recordings cannot be deleted (M2, the owner's decision of 28 December 2026).
- [X] T023 "Merging up" says everything the second branch to merge has to do (L7).
- [X] T024 DEVSPEC and `docs/content-copy.md`: the review's changes and the `library_remove_grapheme_sound` row (L8).
- [X] T025 PRD: R-60 says recordings are never deleted and that a language with recordings cannot be deleted.
- [X] T026 TESTSPEC: the review's scenarios and counts.
- [X] T027 `spec.md`: the review's rules (FR-007, FR-011, a UI text's note, the owner's decision).
- [X] T028 The seeder's Postgres scenario expects the new file key of T020 (found by the full `test:db`).

## Phase 6: On top of #61 and #171

- [X] T029 A language kept for its recordings stays with its reviewers; a delete, an upload and a reviewer write at once all
  finish (one lock order: language row, then allowlist).
- [X] T030 `spec.md` ("Merging up" done as `0045_audio-versions`), DEVSPEC 12 and TESTSPEC for T029.

## Phase 7: Second review

- [X] T031 An upload whose commit is in doubt keeps its file; one whose work failed deletes it, without a read.
- [X] T032 A token's draft follows the same rule: its file is deleted only when its write failed.
- [X] T033 A version's file route decides by the bytes: a version is never answered with another one's.
- [X] T034 A real upload to a real syllable races with the delete of its language (mock and Postgres).
- [X] T035 DEVSPEC, TESTSPEC (every count this branch touched) and `spec.md`: the second review's changes.

## Phase 8: Third review

- [X] T036 Only a recording without a size is answered on a fingerprint that no bytes match: one with a size has a checksum.
- [X] T037 The upload race says what its even and odd rounds prove.
- [X] T038 A commit in doubt that did land leaves the row and its file, for an upload and for a token's draft.
- [X] T039 DEVSPEC, TESTSPEC, `spec.md` and the fragments: the third review's changes.
