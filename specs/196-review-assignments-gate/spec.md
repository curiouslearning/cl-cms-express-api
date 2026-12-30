# Feature Specification: Review assignments stay off until the review flow is switched on

**Feature Branch**: `62-review-assignments-gate` (from `origin/develop` at `3a515b4f`)

**Created**: 2026-12-30

**Status**: Clarified and analysed by the agent; building.

**Input**: the final review of the release into `main`: the product owner decided that the whole review flow stays
switched off until cutover, but `REVIEWERS_ENABLED` only stops an admin from giving someone a reviewer role. Review
assignments (Git Issue #62, slice 1) would be live for all staff. He chose to gate them before the release.

**Issue**: #62 in curiouslearning/cl-cms-express-api. Its own folder, `specs/062-review-assignments`, is merged and closed,
so this follow-up takes the number of the pull request it follows (#196).

**Roadmap**: Stage 1, feature **F17** (review assignments).

**Requirements touched**: R-65 (off until `REVIEWERS_ENABLED`). Read: R-05, R-38, R-59, R-61.

## User Scenarios & Testing

### User Story 1 - Nobody meets review assignments before the owner switches the flow on (Priority: P1)

**Independent test**: start the server without `REVIEWERS_ENABLED` and try every route and tool as each kind of caller.

1. **Given** the setting is off, **When** an admin, an editor, a contributor, a bearer token or nobody calls any route under
   `/api/review-assignments`, **Then** it answers 404 in the standard error shape, as a path that does not exist.
2. **Given** the setting is off, **When** an MCP client lists the tools, **Then** the three `review_assignments_*` tools are
   not among them, and calling one is refused like any name that does not exist.
3. **Given** the setting is off, **When** anyone reads who they are, **Then** `permissions.canUseReviewAssignments` is false.
4. **Given** the setting is on, **Then** everything is as before, and the permission is true for admins, editors and
   contributors, and false for outside reviewers.
5. **Given** the setting is off, **When** an editor sets the review state of an asset (R-61), **Then** it works as before.

## Requirements

- **FR-001**: While `REVIEWERS_ENABLED` is not on, every method and path under `/api/review-assignments` MUST answer 404
  `NOT_FOUND` before any guard.
- **FR-002**: While it is not on, the MCP server MUST neither list nor run the review assignment tools.
- **FR-003**: The session's `permissions` MUST carry the boolean `canUseReviewAssignments`: the setting is on and the caller
  is staff.
- **FR-004**: No new setting, no migration, and no change of the review states of R-61.
- **FR-005**: The contract, the tool catalogue and their tests MUST say and check both states.

## Clarifications (answered by the agent)

- Q: Who may use the feature at all? → A: every staff role; a contributor reads assignments without names today.
- Q: How do the contract test and the tool count treat the off state? → A: like `MCP_ENABLED`. The mount stays in the mount
  table with `enabled: false`, so `docs/openapi.yaml` lists the same operations in both states and each says it answers
  404 while the setting is off. `docs/mcp-tools.md` describes every tool (75) and says which three are missing (72) while
  it is off; `mcp.contract.feature` checks both numbers against the registered tools.
- Q: What happens to assignments made while the setting was on, if it is switched off again? → A: they stay in the
  database, unreachable, and are back when it is on. A deleted language still takes its assignments with it.

## Choices made while building

- One switch for outside reviewers and review assignments: turning `REVIEWERS_ENABLED` on turns both on.
