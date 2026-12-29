# Feature Specification: Roll back to the live revision after a later attempt

**Feature Branch**: `182-rollback-after-failed-publish`

**Created**: 2026-12-29

**Status**: Draft

**Input**: Git Issue #182: "Rolling back to the last recorded revision is refused after a failed publish left other files
live"

**Issue**: [#182 in curiouslearning/cl-cms-express-api](https://github.com/curiouslearning/cl-cms-express-api/issues/182).
This folder is the API's half; the web repository has its own folder with the same number.

**Requirements touched**: R-34 (roll back to an earlier published revision). R-05 (session only) is unchanged.

## Decision

**george, 2026-12-29**: change the rule. A rollback is refused as "the target is live" only when no later attempt exists
after the live revision. When a later attempt exists (a higher-numbered revision in any state), rolling back to the live
revision is accepted: it writes that revision's stored files again and records a new revision.

This deliberately replaces part of spec 036 AC9 and DEVSPEC 25.4 ("not be live"). Decided with it:

- A rollback while an attempt is still running is refused as before (`PUBLISH_RUNNING`).
- An attempt that wrote nothing (for example, files were missing) also allows the rollback; that is accepted.
- The preview's rollback warning applies after such a rollback as after any other.
- Only a person signed in with a session can roll back; tokens still cannot.
- No database migration.

## Clarifications

### Session 2026-12-29 (answered by the agent; its assumptions, not product decisions)

- Q: What does an editor get when the live revision is the target and an attempt is running? → A: `PUBLISH_RUNNING`,
  not `ROLLBACK_TARGET_LIVE`: a later attempt exists, so the target is allowed, and the running attempt then blocks it.
- Q: Does an attempt left running past the 10-minute limit count as a later attempt? → A: Yes. The rollback takes over
  from it, as any new attempt does.
- Q: Does the refusal's message change? → A: No. It is only given when nothing was attempted after the live revision, and
  it is true then.
- Q: Should a failed publish's own message also suggest rolling back? → A: No. "Publish again" is still the right first
  advice; the Publish page offers the rollback next to it.
- Analyze (6 requirements, 6 tasks, all covered; no critical finding): T001 serves both stories, as one condition decides
  both, and is labelled so. FR-002's audit entry is asserted in the scenario of an attempt past the limit. FR-005 needs
  no new scenario: `revisions.access.api.feature` already refuses tokens on this route, which does not change.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Put the last good revision back after a failed attempt (Priority: P1)

A publish or rollback writes its files before it is recorded. When it fails after writing, app users may be getting
files the CMS does not call live. An editor puts the last recorded revision back, without publishing the current
content.

**Why this priority**: today there is no way to do this. The CMS answers that there is nothing to roll back to while
app users have other files.

**Independent Test**: make an attempt fail after it wrote files, roll back to the live revision, and compare the files
app users get with that revision's stored files.

**Acceptance Scenarios**:

1. **Given** revision 1 is live and the next publish wrote its files but could not be recorded, **When** an editor rolls
   back to revision 1, **Then** revision 1's files are written again and revision 3 is recorded as a rollback of 1.
2. **Given** revision 2 is live and a rollback to revision 1 wrote its files but could not be recorded, **When** an
   editor rolls back to revision 2, **Then** revision 2's files are written again and revision 4 is recorded as a
   rollback of 2.
3. **Given** revision 1 is live and the next publish stopped part-way, **When** an editor rolls back to revision 1,
   **Then** revision 1's files are written again, also over the files the stopped publish wrote, and a new revision is
   recorded.
4. **Given** revision 1 is live and a later attempt has been running past the 10-minute limit, **When** an editor rolls
   back to revision 1, **Then** that attempt is recorded as failed and the rollback is accepted.
5. **Given** revision 1 is live and the next publish was refused before it wrote anything, **When** an editor rolls back
   to revision 1, **Then** the rollback is accepted.

---

### User Story 2 - The refusals that still hold (Priority: P2)

An editor is still told when a rollback makes no sense or must wait.

**Why this priority**: the change must not open more than the decision says.

**Independent Test**: roll back to the live revision with no later attempt, and with one running.

**Acceptance Scenarios**:

1. **Given** revision 1 is live and nothing was attempted after it, **When** an editor rolls back to revision 1, **Then**
   it is refused with `ROLLBACK_TARGET_LIVE`, nothing is written and no revision is recorded.
2. **Given** revision 1 is live and a later attempt is running (under 10 minutes), **When** an editor rolls back to
   revision 1, **Then** it is refused with `PUBLISH_RUNNING`, nothing is written and no revision is recorded.

### Edge Cases

- The accepted rollback becomes the new live revision with nothing attempted after it, so rolling back to it at once is
  refused as live, and the revision it restored is now an ordinary earlier revision.
- The accepted rollback itself fails: it is a later attempt too, so the editor can try again.
- A failed or running revision is still never a target (`ROLLBACK_TARGET_NOT_PUBLISHED`).
- A language file that only the failed attempt wrote (a language the live revision does not have) stays in storage, but
  the restored index does not list it. This is how every rollback works today.
- A later attempt starts between the check and the write: the one-attempt-at-a-time rule refuses one of the two.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The CMS MUST accept a rollback to the live revision when any revision with a higher number exists.
- **FR-002**: Such a rollback MUST go through the same steps as any rollback: the stored files checked and written
  again, a new revision recorded that names the restored one, one audit entry.
- **FR-003**: The CMS MUST refuse a rollback to the live revision with `ROLLBACK_TARGET_LIVE` when no higher-numbered
  revision exists, writing and recording nothing.
- **FR-004**: The CMS MUST refuse a rollback with `PUBLISH_RUNNING` while another attempt is running, the live revision
  as the target included.
- **FR-005**: Who can roll back MUST NOT change: an editor signed in with a session, never a token.
- **FR-006**: The API contract, the publish status tool's description for AI clients and the living documents MUST say
  the new rule.

### Key Entities

- **Revision**: one attempt to publish or roll back: a number, a state (running, published, failed) and its files. The
  live revision is the published one with the highest number. No field changes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After each kind of failed attempt in User Story 1, one rollback puts back 100% of the live revision's
  files.
- **SC-002**: A rollback to the live revision with nothing attempted after it is refused in every case, with nothing
  written.
- **SC-003**: No stored data changes shape, and every existing rollback scenario passes unchanged.

## Assumptions

- The refusal keeps its code, status, details and message: with no later attempt, "already live, so there is nothing to
  roll back to" is still true.
- "Publish again" stays the advice in a failed publish's message. Rolling back is now possible too, and the web
  application offers it.
- The rollback answers and records nothing extra to mark that its target was the live revision: the history shows it.
