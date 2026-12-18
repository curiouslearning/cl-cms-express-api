# Feature Specification: Home page summary (API half of issue #111)

**Feature Branch**: `111-home-summary` (from `origin/develop` at `f0b09a8`)

**Created**: 2026-12-16

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #111 in curiouslearning/cl-cms-express-api ("Home page: what needs attention"), its API part:
"summary endpoint for the Home page, with its contract and scenarios". Decided on 16 Dec 2026: one summary endpoint
serves the page from the start (calling the existing endpoints would take about 3N + 4 calls for N languages).
Milestone: Release (Manifest v2). Roadmap: Stage 4, F24.

**Requirements touched**: new **R-51** (a signed-in summary of what needs attention, for the Home page). It reads,
and does not change, R-06/R-07 (languages), R-13 (library summary), R-28 (asset checks), R-29 (app problems), R-33 and
R-34 (preview and live revision) and R-48 (UI text audit). No table, no migration, no write.

**Scope**: this repository only. The Home page itself (route, menu item, `/` opening Home) is the web repository's
part of #111 and comes later. Out of scope: the "manifest failing its cross-check" row (needs #116), review
assignments, AI first-pass flags and AI publish requests (#40, #42, #62).

## Clarifications

### Session 2026-12-16 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: What does "apps published" mean in the readiness table: apps live in the current revision, or apps switched on
  in each language's Apps tab? → A: **Apps in the live revision**: the number of apps in the language's file of the
  live revision (0 when the language is not live or nothing has been published). "Published" in the PRD means what
  Publish put in the public files (R-32, R-34), and what app users have now is what a Home page should report. The
  number switched on is what the next Publish would ship; the differences already show in the row "changes waiting to
  be published". The row also gives `total`, the apps in the language's list that are not removed, so the page can
  say "2 of 3". Source: the live revision's stored files, read the way `revisions_get_status` reads them (DEVSPEC
  25.5).
- Q: Who is the publish card's "who"? `startedBy` is the editor's email. → A: **The email, as `GET
  /api/revisions/live` gives it** (`publishedBy` for the live revision, `startedBy` for a running one). The users table
  has no name; the only display name is the Google profile name kept on a session, which ends after 14 days and is
  absent for mock sign-in, so it cannot name a past publisher reliably. Every signed-in role already reads the email
  on `GET /api/revisions/live`, so this shows nothing new. The id-and-role form (`PersonRef`) stays the MCP tool's
  rule for AI clients (R-38); the page is for staff.
- Q: Does an MCP tool also expose the summary? → A: **No.** R-38 lists the tool areas; publish status is already
  `revisions_get_status`, the UI text needs are `library_list_ui_text_to_translate`, and the game checks are
  `requirements_list_missing`. The summary is the web page's read model; `docs/mcp-tools.md` is unchanged.
- Q: Which languages does the readiness table list? → A: Every language that is not `retired` (In setup and Active),
  in code order (the root collation, as `GET /api/languages`). Retired languages are hidden from pickers (R-07) and the
  UI text audit leaves them out; they are counted only in the status counts.
- Q: Percentages ("audio linked %", "UI text approved %")? → A: The API gives the counts (items and items missing
  audio; English strings and approved, draft, missing and out-of-date translations). The page works out and rounds
  the percentages: presentation stays in the web app.
- Q: What counts as "library items" and "missing audio"? → A: The library summary's counts (R-13) of the five game
  types (letters, phonemes, syllables, words, sentences); UI text is not a library item here (it has its own column)
  and its recording is never "missing" (R-13).
- Q: What is a "library check that is short"? → A: A visible app's check (R-28, `GET /api/languages/{code}/assets`)
  whose status is `blocking` (a rule is short) or `check-failed` (the check could not run). `warnings` (enough items
  pass, some fail a non-blocking check) is not short; it is counted in the table's check column only.
- Q: Which apps "can't be published"? → A: The preview's rule (DEVSPEC 25.3): an app with state `on` in an `active`
  language that has at least one problem. The count is the number of such apps; the row lists each with its
  problems. It is worked out from the app lists, so it is answered even when the preview fails.
- Q: The preview can fail (422 `V2_INVALID_FILE`). → A: The summary is still answered: `publish.pending` is null and
  `publish.pendingError` holds `{code, message}`, as `revisions_get_status` does. Any other error is a 500.
- Q: Which languages are in the UI text row and count? → A: The audit's languages (every language but English and
  retired ones). The count "not yet approved" is missing + draft + out of date over them; the row lists the languages
  with at least one missing or out-of-date string (a draft alone waits for approval, not for translation).
- Q: Path and access? → A: `GET /api/home/summary`, mount `/api/home`, access `signed-in`, every role, no role guard.

### Session 2026-12-16 (analyze, answered by the agent)

- Q: The constitution asks every feature for repository contract scenarios; this feature has no repository. → A: Like
  `activity-library` (a read model), it owns no table and no repository; it has API and service scenarios. Recorded
  in the plan's Complexity Tracking.
- Q: The preview and the checks both build every language's app list and open its library. → A: Accepted: one call
  replaces about 3N + 4; the summary does in one request what those calls did. Not optimised further (YAGNI).

### Session 2026-12-16 (independent review of pull request #126, answered by the agent)

- Q: Finding 1, every language's library summary and checks ran at once on a pool of 8 connections. → A: They run one
  language at a time, as Publish's snapshot does (`revisions.snapshot.ts`). Sharing one opened library and one app
  index between the summary and the checks of a language is later work, not part of #111.
- Q: Finding 2, one language whose library summary or checks throw (a registry defect, for example) failed the
  whole page with a 500. → A: Isolated per language. The summary still answers 200; the row's new `failed` lists
  `library` and/or `checks`; a failed library summary makes the row's `library` null (and leaves it out of the
  missing-audio count); failed checks count each visible app as `checkFailed` and list it in the short checks with a
  fixed message that points to the server log, where the error is logged with the language and the part. Sources read
  once for all languages still fail the request: there is nothing per language to keep.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what needs attention in one read (Priority: P1)

A person who signs in to the CMS opens the Home page. The page asks the API once and shows the counts, the rows of
things to fix and the publish card.

**Why this priority**: it is the page's whole purpose; without it the page needs about 3N + 4 calls.

**Independent Test**: signed in as any role, `GET /api/home/summary` answers 200 with the counts, the attention rows
and the publish card for the seeded data.

**Acceptance Scenarios**:

1. **Given** the seeded data, **When** a contributor reads the summary, **Then** it answers 200 with the languages
   counted by status, the library items missing audio, the UI text not yet approved and the apps that cannot be
   published.
2. **Given** an Active language with an app switched on that has a problem, **When** the summary is read, **Then** the
   app is counted as one that cannot be published and listed with its problems.
3. **Given** a visible app whose library check is short, **When** the summary is read, **Then** it is listed under the
   short checks with its status.
4. **Given** languages with missing or out-of-date UI text, **When** the summary is read, **Then** each is listed with
   its missing and out-of-date counts.
5. **Given** no credentials, **When** the summary is read, **Then** the answer is 401.

### User Story 2 - The publish card (Priority: P1)

The page shows the live revision (its number, when and by whom it was published), a running publish if any, and one
line about what the next Publish would change.

**Independent Test**: publish once, change nothing, read the summary: the live revision is there with its publisher
and nothing is waiting.

**Acceptance Scenarios**:

1. **Given** nothing was ever published, **When** the summary is read, **Then** `live` is null and the pending part
   says what a first Publish would do.
2. **Given** a published revision, **When** the summary is read, **Then** `live` gives its number, when it finished,
   who started it and its summary, and the pending part says whether anything is waiting.
3. **Given** a publish is running, **When** the summary is read, **Then** `running` gives its number, who started it
   and when.
4. **Given** the files a Publish would write fail their check, **When** the summary is read, **Then** it still answers
   200 with `pending` null and the error's code and message.

### User Story 3 - Language readiness table (Priority: P2)

For every language in setup or active, the page shows its status, library items and audio, UI text approval, apps
published and library checks.

**Independent Test**: read the summary and compare one language's row with its library summary, the UI text audit,
its app list, its asset checks and the live revision.

**Acceptance Scenarios**:

1. **Given** the seeded languages, **When** the summary is read, **Then** the table lists every language that is not
   retired, in code order, and no retired one.
2. **Given** a language published with one app, **When** the summary is read, **Then** its row says 1 app published.
3. **Given** English, **When** the summary is read, **Then** its UI text column is null (English is the source).

### Edge Cases

- No languages: the counts are zeros, the rows and the table are empty, the publish card has no live revision.
- A language deleted after it was published: it is not in the table (it is not in the CMS); the pending changes show
  it dropped.
- A retired language: counted under `retired`, nowhere else.
- A check that throws an API error is `check-failed` (as on `GET /api/languages/{code}/assets`), listed as short.
- The preview fails with an API error: answered with `pendingError`; any other error is a 500.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `GET /api/home/summary` MUST answer anyone signed in (session or bearer token, every role) and 401
  without credentials. It MUST write nothing.
- **FR-002**: `counts.languages` MUST give the number of languages in each status (`draft`, `active`, `retired`).
- **FR-003**: `counts.missingAudio` MUST be the sum, over languages that are not retired, of the library summary's
  `missingAudio` of the five game types.
- **FR-004**: `counts.uiTextNotApproved` MUST be the sum of missing, draft and out-of-date strings over the UI text
  audit's languages.
- **FR-005**: `counts.appsThatCannotPublish` MUST be the number of apps with state `on` and at least one problem in
  `active` languages; `attention.appProblems` MUST list each as `{langCode, appId, title, problems}`, by language
  code then the app list's order.
- **FR-006**: `attention.shortChecks` MUST list each visible app, in languages that are not retired, whose check is
  `blocking` or `check-failed`, as `{langCode, appId, title, status, message}`.
- **FR-007**: `attention.uiText` MUST list each audit language with missing or out-of-date strings, as
  `{langCode, displayName, missing, outOfDate}`, in the audit's order.
- **FR-008**: `publish.live` MUST be null before the first publish, else `{number, publishedAt, publishedBy,
  rollbackOf, summary}` of the live revision (`publishedAt` its finish time, `publishedBy` the email that started it).
  `publish.running` MUST be null or `{number, startedBy, startedAt}`.
- **FR-009**: `publish.pending` MUST be `{comparedTo, summary, anythingToPublish, changes}` from the preview, each
  change `{langCode, change, reason, apps}` (`apps` = the number of app changes), and `publish.pendingError` null;
  when the preview fails with an API error, `pending` MUST be null and `pendingError` `{code, message}`.
- **FR-010**: `languages` MUST list every language that is not retired, in code order, each
  `{code, displayName, status, library: {items, missingAudio}, uiText, apps: {published, total}, checks}`: `uiText`
  null for English, else `{total, approved, draft, missing, outOfDate}` from the audit; `apps.published` the apps in
  the language's file of the live revision (0 when none), `apps.total` its apps that are not removed; `checks` the
  number of visible apps' checks per status (`complete`, `warnings`, `blocking`, `noRequirements`, `checkFailed`).
- **FR-011**: The operation MUST be documented in `docs/openapi.yaml` (`operationId` `getHomeSummary`, security for
  session and bearer, `x-roles` all three roles, as every read open to any role) and the contract test MUST pass.
- **FR-012**: It MUST work with `DATA_SOURCE=mock` and on Postgres (the API scenarios run on both).

### Key Entities

- **Home summary**: `counts`, `attention`, `publish`, `languages`. A read model: nothing is stored.
- **Language readiness**: one row per language in setup or active.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The Home page needs one request to the API, whatever the number of languages (was about 3N + 4).
- **SC-002**: Every number on the page matches what the existing pages show for the same data (each source is the
  same service those pages read).
- **SC-003**: The contract test, the API scenarios (mock and Postgres) and the service scenarios pass.

## Assumptions

- The summary is read when the page opens; it is not cached (data changes with every edit).
- People see emails already in the CMS; the publisher's email adds nothing new to what signed-in staff can read.
- The web page (a later piece of #111) works out percentages and wording.
