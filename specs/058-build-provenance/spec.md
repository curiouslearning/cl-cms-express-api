# Feature Specification: Build provenance, first part (publishes and uploads)

**Feature Branch**: `58-build-provenance` (from `origin/develop` at `f7f31632`)

**Created**: 2026-12-30

**Status**: Clarified and analysed by the agent; building.

**Input**: Git Issue #58, "F21 · Build provenance", with the owner's scope of 30 Dec 2026: publishes and uploads now; the
part about builds waits for one-step build (#56).

**Issue**: #58 in curiouslearning/cl-cms-express-api. It stays open: builds (#56) and the developer route (#59) are left.

**Roadmap**: Stage 2, feature **F21**.

**Requirements touched**: new R-66. Read: R-05, R-14, R-18, R-19, R-28, R-32, R-34, R-38, R-41, R-54, R-60, R-61.

## User Scenarios & Testing

### User Story 1 - What a published version was made from (Priority: P1)

A person looks at a version of a game and sees which library snapshot its last Publish used, which recordings, and in what
review state they were then, whatever changed since.

1. **Given** a language whose games use library assets, **When** an editor publishes, **Then** the revision keeps, for the
   language, a snapshot of its library as it was, the assets each of its games uses, and each asset's review state and that
   of its served recordings.
2. **Given** nothing changed in the library since its latest snapshot, **When** an editor publishes, **Then** that snapshot
   is the one recorded and no new one is stored.
3. **Given** a review state or a recording changes after the Publish, **When** the version's provenance is read, **Then** it
   still shows what it was at the Publish.
4. **Given** a rollback, **Then** the new revision has the provenance of the revision it put back.
5. **Given** a revision published before this feature, **Then** its provenance reads as not recorded (null), never guessed.
6. **Given** the provenance of a language cannot be worked out, **When** an editor publishes, **Then** the Publish goes on
   and the revision says so in a warning.

### User Story 2 - Where an uploaded ZIP came from (Priority: P1)

1. **Given** a new upload, **Then** its version records the uploader's user id and role, the time and the ZIP's SHA-256, and
   says that it was not built from a snapshot.
2. **Given** a version uploaded before this feature, **Then** its checksum and role read as not recorded, and the uploader
   and time it always had are shown.

### User Story 3 - Read it on REST and through MCP (Priority: P1)

1. **Given** any staff role or token, **When** it reads `GET /api/content-items/{id}/provenance`, **Then** it gets both
   parts, with people as user id and role, never a name or an email.
2. **Given** an MCP client, **When** it calls `content_items_get_provenance`, **Then** it gets the same, its lists capped.
3. **Given** the public files of a Publish, **Then** they are what they were before this feature.

## Requirements

- **FR-001**: A Publish MUST store, per language file it writes, the snapshot id, the keys each game uses, and per asset its
  review state and those of the recordings it served. A rollback copies its target's.
- **FR-002**: A snapshot is taken through the library's own rule (reused when nothing changed), only once every file the
  Publish needs was found, and only for a language whose games use at least one library asset. It is stored with the
  published revision, in one transaction: a Publish that fails leaves none.
- **FR-003**: Audio fingerprints are read from the snapshot, which is immutable; they are not stored twice.
- **FR-004**: Working provenance out MUST never stop or fail a Publish; a language left out gives a
  `PROVENANCE_NOT_RECORDED` warning on the revision and one log line.
- **FR-005**: An upload MUST store the ZIP's SHA-256 and the role it was made with.
- **FR-006**: The read route is signed-in, any staff role; `?revision=n` picks an older Publish; without it, the newest
  published revision that ships the version answers. A version that shipped in several languages (an engine, a book)
  lists the assets of one, named with `?langCode=`; without it, each language has its counts by review state.
- **FR-007**: No name or email in the provenance answer. Published files, public routes and the revision routes do not
  carry it.
- **FR-008**: The migration only adds nullable columns, with a guarded down. Nothing is backfilled.

## Clarifications (answered by the agent)

- Q: A Publish reads the live library, not a snapshot. Which snapshot did it use? → A: the one that holds the library as it
  was then. Naming the latest existing one would be wrong whenever something changed after it, so the Publish asks the
  library for a snapshot; the library answers the latest one when nothing changed.
- Q: Which assets does a version use? → A: what the asset set already counts (R-28), per game: the items its requirement
  rules match, and those a live gameplay document of its engine's app points at. An engine or book version answers per
  language that ships it.
- Q: What is the review state of an asset with recordings? → A: both are kept apart, as in the library: the asset's own
  state, and one per served recording (a letter has one per sound). `changedSince` is kept too.
- Q: Whose role? → A: the role the upload was made with (an `upload` token acts as a contributor, whoever owns it). The
  user id is found from the uploader's stored email, whose row is never deleted.
- Q: Which checksum? → A: SHA-256 of the ZIP as uploaded, in hex, as the pack manifest gives per file.
- Q: Who may read it? → A: everyone who reads the version today.
- Q: The developer route (#59)? → A: not touched. This route serves signed-in staff and tokens; the developer route is
  left for #59.

## Choices made while building

- **A Publish may take a snapshot** in the name of the person who publishes. A language that has a snapshot cannot be
  deleted, only retired (already so, section 14), so a language published with library assets now cannot be deleted
  afterwards. The owner decided on 2026-12-31 that it stays so: a published language is retired, never deleted. The refusal
  says it when snapshots are the only reason.
- The snapshot holds the library as it was read before the files were written, and is stored when the revision is recorded.
  Two Publishes never overlap; a snapshot taken by hand in between gets the lower number, and is reused when identical.
- The latest snapshot is the one whose library was read last (`created_at`, then day and number), not the one with the highest
  number: otherwise a snapshot by hand of a newer library, taken during a Publish, would give way to the Publish's older one.
  Numbers keep the order of storing, as taking one when the library is read would leave gaps after a failed Publish.
- A snapshot that cannot be stored leaves its language out of the record with the usual warning; the Publish stands.
- A language whose games use no library asset records no snapshot (null) and no assets: it used none.
- A failed revision keeps no provenance.
- When one of the games that use a version could not be recorded, the version's record in that language is null as a
  whole: a list that leaves assets out without saying so would be wrong.
- The migration is `0050` (first built as `0051`, while another branch held that number; renumbered in T011).
