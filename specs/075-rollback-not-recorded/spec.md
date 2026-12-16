# Feature Specification: Rollback that cannot be recorded says to roll back again

**Feature Branch**: `71-rollback-message` (from `origin/develop` at `0f35fe6`)

**Created**: 2026-12-16

**Status**: Ready (clarified and analysed by the agent; see Clarifications)

**Input**: A finding of the independent review of the merged pull request #109 (Git Issue #71, "Writes that can leave
things half done"). When a rollback's files are written and live but recording the revision fails, the answer is
503 `PUBLISH_NOT_RECORDED` with the publish wording, "Publish again to record it". Following that advice would
publish the current CMS content over the rollback and undo it for app users.

**Issue**: #71 in curiouslearning/cl-cms-express-api. Its number is already used by `specs/071-half-done-writes`
(merged, not edited), and `072` to `074` are taken, so this folder takes the next free number, `075`.

**Requirements touched**: R-34 (rollback). R-32 (publish) is read, not changed. No new requirement id.

## Clarifications

### Session 2026-12-16 (clarify, answered by the agent from the review finding, the code and the living documents)

- Q: What should the rollback's message say? → A: "The files of revision N were put back, but the rollback could not
  be recorded. Roll back to revision N again to record it." N is the revision rolled back to. Rolling back again
  works: the database still holds the earlier live revision as live, so N is not live there and the rollback is
  accepted; it writes the same stored files again and records them.
- Q: Does the publish message change? → A: No. A publish keeps "The files were published, but the revision could not
  be recorded. Publish again to record it."
- Q: Do the code, the status or the details change? → A: No. 503 `PUBLISH_NOT_RECORDED` with `{revision, written,
  indexWritten: true, liveChanged: true}` for both; the revision is recorded `failed` with the message the caller
  gets, as before. The details already have no field for the rollback target, and none is added (the contract stays
  as it is; the caller knows which revision it asked to roll back to).
- Q: Can an HTTP scenario force the record to fail? → A: No. The API test harness builds the whole app on the mock
  or Postgres repositories and has no way to make `finish` fail; the service scenarios, which do, cover it.
- Q: Does `PUBLISH_TAKEN_OVER`'s "Publish again" wording for a taken-over rollback change too? → A: No, out of scope
  for this finding; it is noted for later.

### Analysis 2026-12-16 (analyze, answered by the agent)

- Coverage: FR-001 to FR-003 → T001; FR-004 → T001 (openapi) and T002 (DEVSPEC); SC-001 and SC-002 → T001's
  scenario (the message, then the retry). TESTSPEC → T003. No critical, high or medium findings.
- Low: the edge case "the fallback record fails too" has no scenario asserting the rollback wording. The same error
  object is thrown on every path out of the record failure, so it holds by construction; no scenario is added.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An editor whose rollback was not recorded is told the safe retry (Priority: P1)

An editor rolls back to an earlier revision. Its files go live for app users, but the CMS cannot record the
rollback. The answer tells the editor to roll back to that revision again, never to publish, because publishing would
replace the restored files with the current CMS content.

**Why this priority**: the current advice undoes the rollback for app users if followed.

**Independent Test**: a service scenario in which recording a rollback fails.

**Acceptance Scenarios**:

1. **Given** revisions 1 and 2 published and the record failing, **When** an editor rolls back to revision 1, **Then**
   the answer is 503 `PUBLISH_NOT_RECORDED` with the message "The files of revision 1 were put back, but the rollback
   could not be recorded. Roll back to revision 1 again to record it.", which does not say "Publish again"; the
   details are unchanged; revision 3 is recorded `failed` with the same message.
2. **Given** that, **When** the database works again and the editor rolls back to revision 1 again, **Then** the
   rollback is accepted and recorded as revision 4, a rollback of 1.

### User Story 2 - A publish keeps its message (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the record failing, **When** an editor publishes, **Then** the message is still "The files were
   published, but the revision could not be recorded. Publish again to record it."

### Edge Cases

- The fallback record fails too: the answer is the same rollback message; the row times out as before.
- The record turns out written, or taken over: unchanged (201 with the revision, or 409 `PUBLISH_TAKEN_OVER`).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: When a rollback to revision N cannot be recorded after its files are written, the answer's message MUST
  say to roll back to revision N again and MUST NOT say to publish again.
- **FR-002**: A publish that cannot be recorded MUST keep its current message.
- **FR-003**: The status (503), the code (`PUBLISH_NOT_RECORDED`) and the details MUST stay as they are; the failed
  revision MUST record the message the caller gets.
- **FR-004**: `docs/openapi.yaml` (the rollback operation's 503) and DEVSPEC section 25.2 step 7 MUST say what a
  rollback's answer advises.

### Key Entities

- **Revision**: unchanged; a failed rollback revision already keeps `rollbackOf`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In every case where a rollback cannot be recorded, the editor is told to roll back again (0 cases tell
  them to publish).
- **SC-002**: Following the advice puts the rolled-back revision on record at the first retry.

## Assumptions

- The web app shows the API's message as it is; no web change is needed.
- Out of scope (other notes of the same review): the re-read before the 503, the mock's `updateAppWithVersion`, and
  change-log line wrapping.
