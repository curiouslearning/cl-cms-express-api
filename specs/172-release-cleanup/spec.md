# Feature Specification: Cleanup after the 23 Dec release, API part (issue #172)

**Feature Branch**: `172-release-cleanup` (from `origin/develop` at `2f02af71`)

**Created**: 2026-12-28

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #172 in curiouslearning/cl-cms-express-api, "Cleanup after the 23 Dec release": the small
follow-ups from the release of 23 December, with no change to what users see. Its API parts: "remove the unused
`language_app_overrides` table, with a migration and its down file" and "record a token's refused promote, move-back and
publish attempts in the log". Its web parts are the web repository's `specs/172-release-cleanup`.

**Issue**: #172 in curiouslearning/cl-cms-express-api; the folder number matches it. Hardening, not a roadmap stage.
Workflow: CMS flow.

**Requirements touched**: R-54 (the audit log) and R-55 (a manifest's state): a bearer token refused on promote or move
back becomes an entry. R-05 (those actions need a signed-in session) and R-44 (migrations keep the previous image
working) are unchanged.

## Findings

### The table is not unused, so it is not dropped (part 1)

`language_app_overrides` has not been written by the Apps tab or the tools since Git Issue #124, but the live image
(`a981911`, `main`, pinned for the live server on 23 December) and `develop` both still use it. In both:

| Use | Where (`a981911`) | What fails if the table is gone |
|---|---|---|
| Every read or check of a manifest loads its rows (the service's `slots`), although only the change-over uses them | `src/app.ts:550` | Manifest pages, promote, Publish's QA files |
| The start-up change-over loads them when a language has no language manifest, or the one-time refresh has not run | `src/app.ts:964`, `game-manifests.adopt.ts` | The start of the server |
| Deleting a language deletes its rows, in the same transaction | `src/shared/data/repositories.ts:260` | Every language delete |
| The content copy exports and imports it | `src/shared/db/copy/copy-plan.ts:49` | `copy` between environments |

Constitution, Principle V: removing happens "in a later release, once no running image uses it"; the previous image must
keep working on the new schema. A migration that drops the table in this release would break the live image during the
deploy and after a rollback to it.

### Removing the table later (after the review of 28 December)

Without the rows, a language manifest made or rebuilt from the app list loses the language's old choices: its titles and
order, and its on/off. A game that is `off` or `removed` in that language would come back switched on.

**Release 1** stops reading, deleting and copying the rows. It goes ahead only when a read-only check of the live
database shows that nothing needs them any more: no language is without a language manifest, and the start-up step
`121-refresh-untouched-language-manifests` is recorded (until it is, the next start rebuilds the untouched manifests from
the app list). In that release:

- the table stays in `src/shared/db/schema.ts`, so that no migration drops it yet;
- `language_app_overrides` moves from `MOVED_TABLES` to `LEFT_BEHIND`, with its reason
  (`src/shared/db/copy/copy-plan.ts`);
- `docs/content-copy.md` line 58, "Each language's app list", goes from the tables that move.

**Release 2**, once release 1 is the live image, takes the table out of the schema and drops it, with a guarded down.

## Clarifications

### Session 2026-12-28 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: Is the table dropped now? → A: **No.** See Findings. No migration, no down file and no code or test is removed.
- Q: Does this change at least stop using the table, so that the next release can drop it? → A: **No; it is left to a
  person to schedule.** Two things need a decision first: a language without a language manifest would get one from the
  app list without its old on/off, titles and order, and the content copy would leave the rows of an older bundle
  behind. The two steps, each in its own release: (1) stop reading, deleting and copying the rows; (2) once that release
  is the live image, drop the table with a guarded down.
- Q: Which refused token attempts are missing from the log today? → A: **Promote and move back of a manifest.** Publish
  and rollback are recorded since Git Issue #63 (`tokenRefused` in the revisions service, outcome `refused`, reason
  `TOKEN_NOT_ALLOWED`). DEVSPEC 39.6 names the gap: "recording it would need a service call that reads the manifest
  first (left for later)".
- Q: The audit log, or the server's request or error log? → A: **The audit log**, as for Publish and rollback. It already
  has the kinds (`promote`, `demote`), the outcome (`refused`) and the port (`onStateChange`), so nothing is added to the
  table, the route or the web app; an admin reads one log for all four actions. The error log is for entries the store
  refused.
- Q: What does the entry say? → A: What a refused promote's entry says (the manifest's language, id and version; no
  revision), with the token's owner as the actor and the reason Publish gives a token: `TOKEN_NOT_ALLOWED`, "This action
  requires a signed-in session". Never the token.
- Q: Does the refusal wait for the entry? → A: **No**, as on Publish (DEVSPEC 40.2): the 403 is answered at once, so
  neither the read of the manifest nor a slow store can hold it.
- Q: A manifest that does not exist, or an address that is not an id? → A: **Not recorded**, as when a person tries it
  (39.6: "An unknown manifest is not told"). The token still gets its 403.
- Q: And when the manifest cannot be read? → A: The attempt cannot be recorded; a warning with the action and the
  manifest's id goes to the server log.
- Q: A token refused on the old-model promote, demote and publish request (`/api/content-items/:id/promotion`,
  `/demotion`, `/api/publish-requests`)? → A: **Not recorded.** R-54 and R-55 are about Publish, rollback and manifests;
  the old model leaves with Git Issue #45.
- Q: Many refused attempts in a row? → A: The known limit of 40.2 (300 requests a minute) holds for these too. Unchanged.

### Session 2026-12-28 (analyze, answered by the agent)

- Q: Does every requirement have a task? → A: FR-001 to FR-004 in T001; FR-005 in T001 (the scenarios that exist stay);
  FR-006 has no task, as nothing changes (`git diff origin/develop -- drizzle` is empty); the documents in T002 to T004.
- Q: Does any document contradict the change? → A: PRD R-54 and R-55, DEVSPEC 39.6 and 40.2 and the audit log's
  description in `docs/openapi.yaml` say these refusals are not recorded; T001 (the contract) and T002 to T004 correct
  them. No CRITICAL finding.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An admin sees a token's refused promote and move back (Priority: P1)

An AI client's token tries to promote a manifest to QA, or to move one back. It is refused, as today. An admin who opens
the audit log sees the attempt: whose token, when, which manifest, and why it was refused.

**Why this priority**: it is the one behaviour in the API's part of the issue; the log already shows the same for
Publish and rollback.

**Independent Test**: with an `edit` token, ask to promote and to move back a manifest; read the audit log as an admin.

**Acceptance Scenarios**:

1. **Given** a manifest and an `edit` token, **When** the token asks to promote the manifest and then to move it back,
   **Then** both are refused with 403, and the log holds one `promote` and one `demote` entry, `refused`, naming the
   token's owner, the manifest, its language and version, and the reason `TOKEN_NOT_ALLOWED`; never the token.
2. **Given** an audit store that never answers, **When** a token asks to promote a manifest, **Then** it gets its 403
   without waiting.
3. **Given** no such manifest, **When** a token asks to promote or move it back, **Then** nothing is recorded.

### Edge Cases

- The manifest cannot be read: a warning in the server log, no entry; the 403 is unchanged.
- The manifest is already in QA: the entry still says the token was refused for being a token, not for the state.
- A contributor's token: recorded too, as on Publish (the credential is checked before the role).

## Requirements *(mandatory)*

- **FR-001**: A bearer token refused on `POST /api/game-manifests/{id}/promotion` or `/demotion` MUST add one audit entry
  of kind `promote` or `demote`, outcome `refused`, reason `TOKEN_NOT_ALLOWED`, with the token's owner and the manifest's
  id, language and version.
- **FR-002**: The refusal MUST be answered as before (403 `FORBIDDEN`, the same message), without waiting for the entry.
- **FR-003**: An unknown manifest MUST NOT be recorded; a manifest that cannot be read MUST leave a warning.
- **FR-004**: The entry MUST NOT hold the token.
- **FR-005**: Entries of Publish, rollback and a person's promote and move back MUST NOT change.
- **FR-006**: `language_app_overrides` MUST stay: no migration in this change.

## Success Criteria *(mandatory)*

- **SC-001**: Each of the four actions a token is refused on (publish, rollback, promote, move back) leaves one entry.
- **SC-002**: No answer, route, role, table or generated file changes.

## Assumptions

- `a981911` is the live image (cl-cms-infra-tofu pull request 45, merged on 23 December); the live server was not read.
