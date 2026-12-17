# Feature Specification: Spec documents: version numbers and test counts set at merge, by script (issue #137)

**Feature Branch**: `137-spec-numbers-at-merge` (from `origin/develop` at `811a066`)

**Created**: 2026-12-18

**Status**: Ready (clarified and analysed by the agent from the issue, the instructions for this work, the code and
the living documents; see Clarifications)

**Input**: GitHub issue #137 in curiouslearning/cl-cms-express-api ("Spec documents: set version numbers and test
counts at merge, by script"): every branch edits the same few lines of `docs/specs/` (the `**Status:**` version, the
TESTSPEC's counts, the end of each change log), so two open branches always conflict there. The counts come from a
script, change-log lines are fragment files, and the version is taken when the branch is brought up to date for
merging.

**Issue**: #137 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: none. This is workflow tooling, not a roadmap feature: no product requirement (R-01…)
changes, so the PRD and the UISPEC are unchanged.

**Scope**: this repository only (the web repository gets the same change in a follow-up issue after this one is
reviewed): a script with two commands (stamp and check), its configuration, the `gates` CI job, the workflow rules
in `CLAUDE.md` and the constitution, and the DEVSPEC and TESTSPEC sections that describe them.

## Clarifications

### Session 2026-12-18 (clarify, answered by the agent from the issue, the instructions and the living documents)

- Q: Who runs the script, and when (the issue's open point)? → A: **The agent, in the last commit, when the branch is
  brought up to date for merging** (after merging `develop` into it), not CI after the merge: CI has no write access
  to branches, and a commit on `develop` after each merge would break "merge commits only". CI only checks.
- Q: What does CI check? → A: `npm run specs:check` in the `gates` job fails when (a) a fragment is malformed (its
  name or a line), (b) the TESTSPEC's written counts differ from the code while no TESTSPEC fragment is pending (a
  pending one means the stamp will write them), or (c) a document that has fragments also has its `**Status:**` line
  or its change log edited by hand on the branch (compared with the pull request's base branch).
- Q: Why are counts not checked by `npm test` at every commit? → A: A task commit that adds a feature file would
  fail until the branch's last commit; counts are written only by the stamp, so that two branches do not both edit
  the same lines. The check runs in CI and when the agent runs it before pushing; the scenarios of the script itself
  (a wrong count among them) run in `npm test`.
- Q: What does a fragment look like? → A: **`docs/specs/changes/<issue>-<document>.md`**, the document one of
  `prd`, `devspec`, `uispec`, `testspec`; one or more lines `- <author> — <one sentence>` (no date: the stamp adds
  the merge date). One file per changed document per branch; a review fix adds a line to the branch's own file.
- Q: What version does the stamp give? → A: the next minor version (`v0.36` → `v0.37`), once per document per stamp,
  however many fragments it has. The `**Status:**` note becomes the issues of its fragments (`Git Issue #137`, or
  `Git Issues #121, #137`); `**Last updated:**` becomes the stamp date. The `**Trace targets:**` lines of every
  document are rewritten to cite the current versions.
- Q: Two fragments for one document (for example a branch that merged without stamping)? → A: both are joined, in
  order of issue number, into one version bump.
- Q: What counts does the script write? → A: the TESTSPEC section 1 rows `Feature files`, `Scenario lines` (with the
  outlines), `Step files` (with those `npm test` and `npm run test:db` run) and a new row `MCP tools` (entries in
  `docs/mcp-tools.md`, which the MCP contract test keeps equal to the registered tools). Per-section scenario counts
  and section 42's pass counts stay hand-written (out of scope).
- Q: A branch already in flight under the old rule? → A: it finishes under the old rule: when it merges `develop` it
  resolves the documents by hand as before (higher version, every change-log line), adds no fragments (CI refuses the
  mix), then runs `npm run specs:stamp`, which with no fragments only writes the counts and the trace targets.
- Q: What if `develop` moves after the stamp commit? → A: revert the stamp commit (`git revert`, no history
  rewritten), merge `develop`, stamp again.
- Q: Can the script be copied to the web repository? → A: yes: the engine (`scripts/spec-docs.ts`) takes a
  configuration (`scripts/spec-docs.config.ts`: the documents, the fragments folder and the count rows); the web copy
  changes only the configuration.
- Q: Does the constitution change touch a NON-NEGOTIABLE principle? → A: no. Principle III's "the TESTSPEC counts are
  updated to match" stays true (the stamp updates them); the changed rules are in Development Workflow and Living
  Specs. MINOR bump, 1.8.0 → 1.9.0.

### Session 2026-12-18 (analyze, answered by the agent)

- Q: This branch is the first user of its own rule: does it stamp? → A: not yet. Its document tasks write fragments
  and no version; the stamp runs when it is brought up to date for merging, after `develop` takes the other open
  branch (#121 part 3). Its TESTSPEC fragment is pending, so `specs:check` skips the counts on this branch.
- Q: Does section 1's table change shape? → A: only its header (`Value`) and one new row (`MCP tools`); the stamp
  rewrites the three count rows' text into the generated form the first time it runs.
- Q: The first task list split the engine in two tasks (counts; fragments and stamp) in one file. → A: one task
  (T001), since one file cannot be committed green in halves without rewriting it; the later tasks move up by one.

### Session 2026-12-18 (independent review, CHANGES REQUESTED on `a12f0b5`, answered by the agent)

- Q: Nothing enforces the stamp. → A: `specs:check --require-stamped` fails on any file other than `README.md` in
  `docs/specs/changes/` and never skips the counts; CI runs it when the pull request's base is `main` (the release
  pull request) and on a push to `main`. Step 9 of the CMS flow ("merge") names the stamp. A stamp refuses fragments
  of another issue than the branch's own (from the branch name `<issue>-…`) unless `--all` is passed.
- Q: Section 42 and the per-section counts still conflict. → A: a section 42 entry is a fragment,
  `<issue>-testspec-42.md`, a paragraph `**<title>.** <text>` that the stamp dates (`**<title>, YYYY-MM-DD.**`) and
  puts at the top of section 42; it needs a change-log line in the same issue's `testspec` fragment. The per-section
  counts can be derived for every section: each feature file has exactly one row `| \`<file>\` | N (k outlines) | …`
  in a section table (284 of 284 on `a12f0b5`, the base name or the path), and each heading `· N scenarios` is the
  sum of its rows (true of every section but 46, whose rows were stale while its heading was right). So the stamp
  writes those cells and headings, and the check fails on a feature file with no row or a row naming no file. A
  branch still writes the body: a new row (any count, the stamp writes it), prose. Two branches adding rows next to
  each other in one table, or editing one paragraph, still conflict: those keep the "keep both sides" rule.
- Q: `git` missing in the gate image? → A: the scenarios and the entry stop with "the gate container needs git: …"
  naming `env.README.md`.
- Q: The #136 rules (one push; every commit a task)? → A: the stamp commit is the one commit allowed after the
  review, made when the branch is brought up to date for merging; subject `docs(<feature>): stamp the spec
  documents`, no TaskID; its diff is mechanical and needs no second review. "One push" is one push for the reviewed
  work, plus the stamp push at merge time. No NON-NEGOTIABLE principle's wording changes (Principle VIII, whose task
  commits cite a TaskID, is not NON-NEGOTIABLE, and the stamp commit is not a task commit).
- Q: A stamp rewrote the trace targets of documents it did not stamp (the UISPEC), with no change-log line. → A: the
  stamp changes only documents it stamps with a fragment (constitution, Living Specs: every change to a living
  document carries its change-log line): their Status, change log, trace targets, and, for the TESTSPEC, its
  counts. A document without a fragment keeps its trace targets (they cite the versions of its own last change).
  Counts that would change with no TESTSPEC fragment are refused, naming the fragment to add. So a branch under the
  old rule no longer stamps: it writes its counts by hand, as `specs:check` gives them.
- Q: The stamp date? → A: UTC (`--date` still overrides).
- Q: Hand edits with no fragment? → A: on a branch that has any fragment (the new rule), any document whose Status
  line or change log differs from the base fails the check, whether or not it has a fragment.
- Q: Untracked files? → A: the entry counts only the files git tracks (`git ls-files`); fragments are read from the
  folder on disk, so `--require-stamped` sees an untracked one too.
- Q: CRLF and `?`? → A: still refused; the messages say what to do (convert to LF; end with a full stop).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Counts come from the code (Priority: P1)

An agent finishing a branch does not count feature files, scenarios, step files or MCP tools by hand: the stamp
writes them into the TESTSPEC, and CI fails when the written counts differ from the code.

**Why this priority**: the counts are the most edited lines and the easiest to get wrong.

**Independent Test**: on a temporary tree, write counts that differ from its files; the check names each wrong row;
the stamp rewrites them and the check passes.

**Acceptance Scenarios**:

1. **Given** a tree with feature files, step files and an MCP catalogue, **When** the counts are taken, **Then** they
   give the feature files, scenario lines and outlines, step files in each run and MCP tools.
2. **Given** a TESTSPEC whose `Feature files` row says a wrong number, **When** the check runs, **Then** it fails
   naming the row, the written value and the counted value.
3. **Given** a pending TESTSPEC fragment, **When** the check runs, **Then** it does not check the counts.

### User Story 2 - Change-log lines are fragments (Priority: P1)

A branch adds `docs/specs/changes/<issue>-<document>.md` instead of appending to the change log, so two branches never
touch the same line.

**Independent Test**: malformed fragments (a bad name, an unknown document, an empty file, a line without author or
sentence, a line with a date) are refused with the file and line named.

**Acceptance Scenarios**:

1. **Given** a fragment named `137-devspec.md` with one line `- A Person — Did a thing.`, **When** it is read,
   **Then** it is a DEVSPEC change by issue 137.
2. **Given** `notes.md` or `137-readme.md` in the folder, **When** the check runs, **Then** it fails naming the file.
3. **Given** a fragment line `- 2026-12-18 — A Person — Did a thing.`, **When** the check runs, **Then** it fails: the
   date is added at the stamp.

### User Story 3 - The version is taken at merge (Priority: P1)

When the branch is brought up to date for merging, `npm run specs:stamp` bumps every document that has fragments to
its next version, sets the date, joins the fragments into the change log in the exact `- YYYY-MM-DD — <author> —
<sentence>` form and removes them.

**Independent Test**: on a temporary tree with fragments for two documents, the stamp gives each the next version,
the date and the lines; a second run changes nothing; `--dry-run` writes nothing.

**Acceptance Scenarios**:

1. **Given** DEVSPEC v0.34 with one fragment, **When** stamped on 2026-12-18, **Then** its Status reads `v0.35 (Git
   Issue #137) · **Last updated:** 2026-12-18`, the line ends the change log and the fragment is gone.
2. **Given** two fragments for one document, **When** stamped, **Then** it goes up one version and both lines are
   added, in issue order.
3. **Given** a stamped tree, **When** stamped again, **Then** nothing changes.
4. **Given** `--dry-run`, **When** stamped, **Then** the changes are printed and no file is written.
5. **Given** a document whose Status line is malformed, **When** stamped, **Then** it fails naming the document and
   writes nothing.

### User Story 4 - Two branches merge one after the other with no conflict (Priority: P1)

**Independent Test**: in a temporary git repository, two branches from the same base each change the DEVSPEC and the
TESTSPEC body and add fragments; the first is stamped and merged; the second merges the base, is stamped and merges
with no conflict, and the documents carry both versions' lines.

**Acceptance Scenarios**:

1. **Given** two such branches, **When** merged in turn as the rules say, **Then** no merge conflicts and the DEVSPEC
   ends two versions up with both change-log lines.

### User Story 5 - The rules say so (Priority: P2)

`CLAUDE.md` and the constitution describe fragments, the stamp, the check, in-flight branches and a moved `develop`.

### Edge Cases

- A document with fragments whose Status version was changed by hand on the branch: the check (with a base) fails.
- No fragments: the stamp writes only the counts and the trace targets (and nothing when they are current).
- A count row missing from the TESTSPEC: the stamp and the check fail naming the row.
- Requirement ids and section numbers: the script never renumbers anything; it edits only the Status, Trace targets
  and count rows and appends to the change log.
- A `--date` that is not `YYYY-MM-DD`: refused.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `npm run specs:stamp` writes the count rows of the TESTSPEC from the code.
- **FR-002**: A branch records each changed document's change-log line(s) in `docs/specs/changes/<issue>-<doc>.md`.
- **FR-003**: `npm run specs:stamp` bumps each document with fragments to its next version, sets the Status note and
  date, appends the fragments' lines to its change log with the date, removes the fragments and rewrites every
  document's trace targets. It is idempotent and has `--dry-run` and `--date`.
- **FR-004**: `npm run specs:check [-- --base <ref>]` fails on a malformed fragment, on counts that differ from the
  code (unless a TESTSPEC fragment is pending), and, with a base, on a document with fragments whose Status line or
  change log differs from the base's. Errors name the file, row or document.
- **FR-005**: CI's `gates` job runs the check against the pull request's base branch.
- **FR-006**: The engine is configured by one file, so the web repository can copy it changing only that file.
- **FR-007**: `CLAUDE.md` and the constitution state the rules, including in-flight branches and a moved `develop`.
- **FR-008**: No new dependency.

### Key Entities

- **Fragment**: a file `<issue>-<doc>.md` with lines `- <author> — <sentence>`.
- **Count row**: a TESTSPEC section 1 table row whose first cell is a configured label and whose value the script
  writes.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The two-branch scenario merges with 0 conflicts in `docs/specs/`.
- **SC-002**: Bringing a branch up to date takes one command for the documents instead of a hand resolution.
- **SC-003**: A wrong count or a malformed fragment fails CI with a message naming it.

## Assumptions

- The stamp date is the local date on the agent's machine unless `--date` is given.
- Authors write their own name in the fragment, as they did in the change log.
- The web repository's documents have the same header lines (`**Status:**`, `**Trace targets:**`) and a numbered
  `Change log` section; its counts differ and come from its own configuration.
