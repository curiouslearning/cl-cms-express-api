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

- [ ] T001 [US1] Counts. `scripts/spec-docs.ts` (count feature files, scenario lines and outlines, step files per
  run, MCP catalogue entries; read and rewrite the TESTSPEC count rows; compare them), `scripts/spec-docs.config.ts`
  (this repository's documents, fragments folder and count rows). Scenarios first in
  `src/shared/runtime/__tests__/spec-docs.service.feature` (`spec-docs.service.steps.ts`): counts on a temporary tree;
  a wrong written count is named with both values; a missing row is named; the rows are rewritten; the configured
  step-file runs match `jest.config.ts` and `jest.db.config.ts`.
- [ ] T002 [US2, US3] Fragments and the stamp. `scripts/spec-docs.ts`: parse and validate fragments (name, document,
  lines, no date), the next version, the Status line and note, the trace targets, the change-log append, removal,
  dry run, idempotence, clear errors; `docs/specs/changes/README.md` (the format). Scenarios first: one fragment
  stamped; two fragments for one document; a second stamp changes nothing; a dry run writes nothing; malformed
  fragments (bad name, unknown document, empty, bad line, dated line); a malformed Status line; ids and section
  headings untouched.
- [ ] T003 [US1, US2, US3] The entry and the check. `scripts/specs.ts` (`stamp [--dry-run] [--date]`, `check
  [--base <ref>]`, usage, exit codes; `git show` for the base), `package.json` (`specs:stamp`, `specs:check`).
  Scenarios first, running the entry as npm does (tsx) on temporary trees: usage errors; the check passes, fails on a
  wrong count, skips counts with a TESTSPEC fragment pending, fails on a hand-edited Status line or change log with
  fragments (against a git base), passes an old-rule branch (hand edits, no fragments).
- [ ] T004 [US4] The two-branch proof. Scenario in `spec-docs.service.feature`: a temporary git repository, two
  branches each changing the DEVSPEC and TESTSPEC bodies and adding fragments; the first is stamped and merged; the
  second merges the base, is stamped and merged; no conflict; both versions' lines are there.
- [ ] T005 [US1] CI. `.github/workflows/ci.yml` `gates`: fetch the pull request's base and run
  `npm run specs:check -- --base FETCH_HEAD` (without a base on a push to `main`). Scenario first in
  `workflows.service.feature`.

## Phase 2: Rules

- [ ] T006 [US5] `.specify/memory/constitution.md`: Development Workflow ("Merging several branches") and Living
  Specs ("Document updates are tasks") say fragments, the stamp at the last commit, the check, in-flight branches and
  a moved `develop`; MINOR 1.8.0 → 1.9.0, Sync Impact Report, version line. Principle III unchanged.
- [ ] T007 [US5] `CLAUDE.md`: Workflow and Commands (`specs:stamp`, `specs:check`), the SDAD section's steps.

## Phase 3: Living documents (fragments, no version)

- [ ] T008 `docs/specs/DEVSPEC.md` section 34.1 (`gates` runs the spec-documents check) and a new 34.5 (the spec
  documents' numbers); fragment `docs/specs/changes/137-devspec.md`.
- [ ] T009 `docs/specs/TESTSPEC.md`: the introduction (counts by script), section 1 (header `Value`, new row `MCP
  tools`), section 5 (`gates`), section 35 (`spec-docs.service.feature`, `workflows.service.feature`), section 43
  (what counts as passing); fragment `docs/specs/changes/137-testspec.md`.
- [ ] T010 `docs/specs/TESTSPEC.md` section 42: the full gates at the end of the branch; a line in the fragment.
