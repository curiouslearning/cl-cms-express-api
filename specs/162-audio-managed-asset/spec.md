# Feature Specification: Audio as a managed asset (API)

**Feature Branch**: `39-audio-managed-asset` (from `origin/develop` at `2f02af71`)

**Created**: 2026-12-28

**Status**: Draft. Written and clarified by the agent from the issue, the living documents and the code; the clarify
and analyze answers are the agent's, recorded below with their reasons.

**Input**: GitHub issue #39 in curiouslearning/cl-cms-express-api, "F3 · Audio as a managed asset" (CMS Product
Features, Staged plan, Stage 1). The hold in the issue ("deferred until after cutover", 11 Dec 2026) was lifted by the
product owner on 28 Dec 2026.

**Issue**: #39. The folder takes the next free number, 162: 039 is the merged `specs/039-language-apps-mcp`. The web
part (version history, "Replace audio" with a note) is in cl-cms-react-app, on the branch `39-audio-managed-asset-web`.

**Requirements touched**: **R-11** (replacing or removing a recording keeps the earlier one), **R-14** (a snapshot leads
to the recordings it pointed at), **R-58** (an accepted draft becomes a version). New **R-60** (recordings are numbered
versions, never deleted).

## How it works today, and what changes

Today a recording is four columns on its item (key, type, fingerprint, bytes). A new file replaces it at
`<item>/audio.<ext>`: the old bytes are overwritten, or deleted when the extension changes. Removing the audio, or
deleting the item, deletes the file. A snapshot keeps each item's audio fingerprint, which then leads to nothing.

After this change every recording of a word, a letter's sound, a syllable or a sentence that was served is a
**version**: a number per recording slot (1, 2, 3, …), its own file that nothing overwrites or deletes, who uploaded it,
when, and an optional note. The item's own columns still say which file is served, so every read and every public URL
works as before.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Replacing a recording keeps the old one (Priority: P1)

An editor uploads a better recording of a word, with a note saying why. The apps hear the new one at the same address;
the old one is still there, with who uploaded it and when.

**Independent Test**: upload two recordings to a word; the public URL answers the second; the word's version list shows
both, newest first, and the first one's file still answers its bytes.

**Acceptance Scenarios**:

1. **Given** a word with a recording, **When** an editor signed in uploads another with a note, **Then** it is version
   2, current, with the note, the editor and the time; version 1 is kept, not current, and its file downloads.
2. **Given** a letter's sound, a syllable or a sentence, **When** its recording is replaced, **Then** the same.
3. **Given** a recording, **When** an editor removes it, **Then** the item has no audio, the public URL answers 404, and
   its versions are kept, none current; the next upload takes the next number.
4. **Given** an item with recordings, **When** an editor deletes the item (or a letter's sound), **Then** the versions
   and their files are kept and can still be listed by the item's id.
5. **Given** an upload whose item disappears meanwhile, or whose write fails, **Then** no version is recorded, the served
   recording is unchanged and the new file is removed.

### User Story 2 - Existing recordings are version 1 (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a recording stored before this change, **When** the migration has run, **Then** it is version 1 with the
   file it had, and who uploaded it and when only where the CMS knows (an accepted media draft); unknown otherwise.
2. **Given** a recording written by something that records no version (the previous image, the Feed The Monster seed),
   **When** its versions are listed, or it is replaced, removed or deleted, **Then** it is recorded first, as the next
   version, with the uploader unknown.

### User Story 3 - An AI client's recording becomes a version when a person accepts it (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a token's pending recording (REST or `library_set_audio`, with an optional note), **When** an editor signed
   in accepts it, **Then** it is the next version, current, with the note, uploaded by the token's owner at the time it
   was sent; the recording served before is kept.
2. **Given** a pending draft, **When** it is discarded or superseded, **Then** it is never a version.

### User Story 4 - An old snapshot leads to its recordings (Priority: P2)

**Acceptance Scenarios**:

1. **Given** a snapshot of a word's library with a recording, **When** the recording is replaced, removed, or the word
   deleted, **Then** the snapshot's recordings of that word still list the version it pointed at, and its file downloads.
2. **Given** a snapshot of a letter with several sounds, **Then** it lists one version per sound that had a recording,
   whatever happened to the sounds since.
3. **Given** a snapshot taken before this change, **Then** it leads to version 1 where that recording was still the served
   one at the migration; a recording replaced before that was deleted then, and the answer says it was not kept (404).

### Edge Cases

- Two uploads to one recording at the same time: both are kept, with different numbers; the last to commit is served.
- The same file uploaded twice: two versions (each upload is an event with its own person, time and note).
- A version whose file is missing from the store, or was overwritten by the previous image after a rollback: 404 for that
  file, never another recording's bytes.
- UI text recordings: outside this feature, as today (replaced in place); a note on one is a 400.
- Pictures: outside this feature, as today.

## Requirements *(mandatory)*

- **FR-001**: Every recording of a grapheme's sound, a word, a syllable or a sentence that becomes the served one MUST be
  recorded as a version in the same write that serves it: number (from 1, per recording slot, never reused), file, type,
  fingerprint, size, optional note, uploader and time.
- **FR-002**: A version's file MUST have its own key and MUST NOT be overwritten or deleted by a replace, a removal, a
  delete of the sound or item, or an accept.
- **FR-003**: `GET /api/library/assets/:id/audio-versions` (any signed-in caller) MUST list an item's versions, newest
  first, for a deleted item too; 404 for an id the library never had. `uploadedBy` is null for a caller who is not an
  editor, as a snapshot's author is.
- **FR-004**: `GET /api/library/audio-versions/:versionId/file` (any signed-in caller) MUST answer the version's bytes with
  its type; never public.
- **FR-005**: The audio `PUT` routes MUST take an optional multipart field `note` (trimmed, at most 500 characters, empty
  means none; longer is 400), and `library_set_audio` an optional `note`. A media draft MUST keep and show it.
- **FR-006**: The existing audio routes, public URLs, media drafts and token rules (R-58) MUST answer as before.
- **FR-007**: `GET /api/library/snapshots/:id/assets/:assetId/audio-versions` (any signed-in caller) MUST list the versions
  the snapshot pointed at, and in `notKept` the sounds whose recording was not kept: both empty when the item had no
  recording, 404 for an unknown snapshot or item, and 404 saying so when no recording was kept.
- **FR-008**: The migration MUST be expand-only and record the served recordings as version 1.
- **FR-009**: The content copy MUST move the versions and their files, so moved snapshots still lead to them.
- **FR-010**: A version MUST have its own id, so a review state (F20, #40) can be added per version later. No review
  state is added here.
- **FR-011**: A language that has a version or a grapheme audio set MUST NOT be deleted: 409, checked in the delete's own
  transaction too.

### Key Entities

- **Audio version**: one recording that was served, of one slot (an item, or a grapheme's sound).
- **Grapheme audio set**: which recording each sound of a grapheme had, under the grapheme's audio fingerprint, the value
  a snapshot keeps.

## Success Criteria *(mandatory)*

- **SC-001**: After any number of replaces, a removal and a delete, every recording ever served since this change can be
  downloaded.
- **SC-002**: Every recording served at the migration is version 1, with nothing to do by hand.
- **SC-003**: The parent app and the games see no change: same URLs, same answers.

## Clarifications

### Session 2026-12-28 (the agent's answers)

- **The issue says the MCP audio tools create versions; R-58 says a token's file is a draft. Which?** Both: a tool's file
  is a draft, and becomes a version when a person accepts it. R-58 is the product owner's later decision (22 Dec 2026),
  and a version is a recording that was served. The uploader is the token's owner, not the accepter; the audit log
  names the accepter.
- **Are UI text recordings covered?** No. The issue lists words, letter sounds, syllables and sentences.
- **What happens on removal and delete?** The versions stay. The issue asks for never-delete storage and for old
  snapshots to fetch their audio, and a snapshot outlives a deleted item (section 14.2).
- **Who sees who uploaded?** Editors. An email is personal data and the snapshots' author follows that rule. (A draft's
  `createdBy` is shown to every role today; unchanged.)
- **Uploader and time of version 1?** Unknown, except an accepted draft's. The item's `updatedAt` moves with any edit, so
  it would state a wrong time.
- **Can an old version be made current again?** Not in this change: the issue does not ask for it. It can be downloaded and
  uploaded as a new version.
- **How does a snapshot of a letter find its recordings?** Its audio fingerprint is a hash over its sounds', which cannot be
  read back, and the snapshot tables refuse every update. The registry write that stores the fingerprint also stores
  what it was made of, in a table keyed by it.

### The owner's decision (28 December 2026, in the review)

- **What happens to the recordings when their language is deleted?** The language cannot be deleted while it has any; it can
  be retired. The content copy leaves behind and reports the rows of a language that was deleted before this.

### Analyze (2026-12-28)

- Every FR maps to a task (FR-001/002: T002 to T004; FR-003/004: T005; FR-005: T006; FR-006: the existing suites; FR-007:
  T007; FR-008: T001; FR-009: T001; FR-010: T001). No critical finding.
- The scenarios that say a replaced or removed file leaves the store state the old rule; they change with the code, for
  words, sounds, syllables and sentences only.

## Merging up: the migration's number

**The order that applies** (settled on 28 December 2026): the branch of Git Issue #61 merges into `develop` first and its
migration is `0044_user-review-languages`. This branch merges second, so its migration, `0044_audio-versions` until then,
is generated again as `0045_audio-versions` on top of #61's journal and snapshot.

**Precondition**: #61 is on `develop`, and `develop`'s `drizzle/meta/_journal.json` ends with `0044_user-review-languages`.
Nothing is renumbered before that. If its tag is another one, or another migration came in between, the number is the
next one after `develop`'s head and the names below follow it. After merging `develop`:

1. Keep a copy of `drizzle/0044_audio-versions.sql`: its second half, from the comment on the backfill (one `UPDATE` per
   table for the missing fingerprints and the `INSERT … SELECT`s), is hand-written, and `db:generate` does not write it.
2. Remove `drizzle/0044_audio-versions.sql`, `drizzle/meta/0044_snapshot.json` of this branch and its entry in
   `_journal.json`; take `develop`'s `_journal.json` and its `0044_snapshot.json` as they are.
3. `npm run db:generate -- --name audio-versions`. Check that the new file is `0045_audio-versions.sql` and holds only this
   branch's two tables, their indexes and `library_media_drafts.note`. Append `--> statement-breakpoint` to its last
   statement (the generator ends the file without one, and the two would run as one statement), then the backfill.
4. #61 brings a guard, which checks what the generator must have done: the tag's number equals its journal `idx` (45),
   its `when` is later than the one before, and its snapshot's `prevId` is the `id` of `0044_snapshot.json`.
5. Rename `drizzle/down/0044_audio-versions.sql` to the new tag, and the tag in its header comment; follow the tag in
   `docs/migrations.md` (its row, after #61's), DEVSPEC section 33 (the head and the number of migrations) and 8.2, and the
   TESTSPEC lines that name it.
6. Tests that hold the head's tag, the count or the list of tags: `src/shared/db/__tests__/rollback.db.feature` (every
   "rolled back …" list, "head", the "applied of" counts, and the two scenarios of this migration, which roll back to the
   one before it, now `0044_user-review-languages`), `rollback.db.steps.ts` (the steps of those two scenarios) and
   `scripts.db.feature` ("head", the "rolled back" list). `copy-plan.ts` and its tests go by table name;
   `copy-plan.service` fails when a table of the other branch is in no list.
7. A local database that ran the old `0044_audio-versions` is reset (`npm run db:reset`), never edited. Then
   `npm run test:db`.
