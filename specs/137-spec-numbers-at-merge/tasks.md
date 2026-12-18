# Tasks: Spec documents: version numbers and test counts set at merge, by script

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/specs-cli.md](contracts/specs-cli.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (asked for this work). Before each commit: `npm run typecheck`, `npm run lint` and the tests of
the files the commit touches; a documents-only commit runs lint and the `env-docs`, `developer-spec.service` and
`architecture` tests. The full gates (`typecheck`, `lint`, `test:coverage`, build, `test:db`) run once at the end of
the branch, in the gate containers.

**Living documents**: this branch is the first user of its own rule. Its document tasks write fragments in
`docs/specs/changes/` and pick no version; the stamp runs when the branch is brought up to date for merging.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1, US2, US3] The engine. `scripts/spec-docs.ts` (count rows read, counted and rewritten; fragments
  parsed and validated: name, document, lines, no date; the next version, the Status line and note, the trace
  targets, the change-log append, removal; idempotent; one error per problem; the check, with an optional base
  reader for hand edits) and `scripts/spec-docs.config.ts` (this repository's documents, fragments folder and count
  rows). Scenarios first in `src/shared/runtime/__tests__/spec-docs.service.feature` (`spec-docs.service.steps.ts`):
  counts on a temporary tree; a wrong written count is named with both values; a feature file added since the stamp;
  a missing row; counts not checked while a TESTSPEC fragment is pending; one fragment stamped; two fragments for one
  document; a fragment of several lines; the next version; a second stamp changes nothing; only the owned lines
  change; malformed fragments; a malformed Status line; a bad date; the configured step-file runs match what Jest
  lists. (Analyze: T001 and T002 of the first list were one file and are one task.)
- [X] T002 [US1, US2, US3] The entry and the check. `scripts/specs.ts` (`stamp [--dry-run] [--date]`, `check
  [--base <ref>]`, usage, exit codes; `git show` for the base), `package.json` (`specs:stamp`, `specs:check`), `docs/specs/changes/README.md` (the fragment format).
  Scenarios first, running the entry as npm does (tsx) on temporary trees: usage errors; the check passes, fails on a
  wrong count, skips counts with a TESTSPEC fragment pending, fails on a hand-edited Status line or change log with
  fragments (against a git base), passes an old-rule branch (hand edits, no fragments).
- [X] T003 [US4] The two-branch proof. Scenario in `spec-docs.service.feature`: a temporary git repository, two
  branches each changing the DEVSPEC and TESTSPEC bodies and adding fragments; the first is stamped and merged; the
  second merges the base, is stamped and merged; no conflict; both versions' lines are there. `env.README.md`: the
  gate container installs `git` (the slim image has none). Control, not committed: with the change-log lines
  appended by hand instead of fragments, the same scenario reports a CONFLICT.
- [X] T004 [US1] CI. `.github/workflows/ci.yml` `gates`: fetch the pull request's base and run
  `npm run specs:check -- --base FETCH_HEAD` (without a base on a push to `main`). Scenario first in
  `workflows.service.feature`.

## Phase 2: Rules

- [X] T005 [US5] `.specify/memory/constitution.md`: Development Workflow ("Merging several branches") and Living
  Specs ("Document updates are tasks") say fragments, the stamp at the last commit, the check, in-flight branches and
  a moved `develop`; MINOR 1.8.0 → 1.9.0, Sync Impact Report, version line. Principle III unchanged. `.specify/templates/tasks-template.md`: the
  documents' final phase (body and fragment).
- [X] T006 [US5] `CLAUDE.md`: Workflow and Commands (`specs:stamp`, `specs:check`), the SDAD section's steps.

## Phase 3: Living documents (fragments, no version)

- [X] T007 `docs/specs/DEVSPEC.md` section 34.1 (`gates` runs the spec-documents check) and a new 34.5 (the spec
  documents' numbers); fragment `docs/specs/changes/137-devspec.md`.
- [X] T008 `docs/specs/TESTSPEC.md`: section 1 (a paragraph: counts by script; the introduction is left alone, so another
  open branch that appends to it does not conflict), section 1 (header `Value`, new row `MCP
  tools`), section 5 (`gates`), section 35 (`spec-docs.service.feature`, `workflows.service.feature`), section 43
  (what counts as passing); fragment `docs/specs/changes/137-testspec.md`.
- [X] T009 `docs/specs/TESTSPEC.md` section 42: the full gates at the end of the branch; a line in the fragment.

## Phase 4: The independent review (CHANGES REQUESTED on `a12f0b5`)

One task per finding, test first (the red result is in each commit body). Fast mode as above.

- [X] T010 [Review 1] Enforce the stamp: `specs:check --require-stamped` (any file but `README.md` in the fragments
  folder fails; counts never skipped); CI runs it when the pull request's base is `main` and on a push to `main`; a
  stamp refuses fragments of another issue than the branch's (`<issue>-…`) unless `--all`; step 9 of the CMS flow in
  `CLAUDE.md` and the constitution names the stamp.
- [X] T011 [Review 2] Section 42 entries as fragments (`<issue>-testspec-42.md`, dated and put at the top of section
  42 by the stamp); the per-section scenario counts (table cells and `· N scenarios` headings) written by the stamp
  and checked; the rows and prose stay by hand with "keep both sides" in `CLAUDE.md` and the constitution; the
  two-branch scenario adds section 42 entries and the counts of a section table.
- [X] T012 [Review 3] `git` missing: the scenarios and the entry stop with "the gate container needs git: …"
  naming `env.README.md`.
- [X] T013 [Review 4] `CLAUDE.md` and the constitution: the stamp commit after the review (no TaskID, mechanical, no
  second review), one push for the reviewed work plus the stamp push at merge time.
- [X] T014 [Review 5] The stamp changes only documents it stamps with a fragment (trace targets, counts); counts
  that would change with no TESTSPEC fragment are refused; the rules for an old-rule branch follow.
- [X] T015 [Review 6] The stamp date is UTC.
- [X] T016 [Review 7] On a branch with any fragment, a Status line or change log changed against the base fails the
  check for every document.
- [X] T017 [Review 8] The entry counts only the files git tracks.
- [X] T018 [Review 9] CRLF and a `?`-ending sentence: still refused, the messages say what to do.

## Phase 5: Living documents after the review (fragments, no version)

- [X] T019 `docs/specs/DEVSPEC.md` 34.1 and 34.5; the fragment `137-devspec.md`.
- [X] T020 `docs/specs/TESTSPEC.md` sections 1, 5, 35 and 43; section 42's hand-written entry of T009 moved into the
  fragment `137-testspec-42.md`; the fragment `137-testspec.md`.
- [X] T021 Section 42 fragment: the branch's full gates after the review.

## Phase 6: The second review (APPROVE WITH NITS)

- [X] T022 [Nit A] Outside git as git sees it (a worktree's `.git` outside the container's mount, or "dubious
  ownership"), the entry names both causes and `env.README.md`; `env.README.md` gives a command that works from a
  worktree.
- [X] T023 [Nit B] Step 9 of the CMS flow: stamp "when the branch has fragments", in `CLAUDE.md` and the constitution.
- [X] T024 [Nit C] A `· 1 scenario` heading (singular) is read and written, with a scenario.
- [X] T025 [Nit D] `Example:` counts as a scenario and `Scenario Template:` as an outline, with a scenario.
- [X] T026 [Nit E] Scenarios: a feature file with two table rows; a base name two feature files share.
- [X] T027 [Nit F] The `--require-stamped` message says a fragment already on `develop` needs a fix-up branch that
  stamps with `--all`.
- [X] T028 The second review in the documents: DEVSPEC 34.5 and TESTSPEC 35 bodies, a line in each fragment.
