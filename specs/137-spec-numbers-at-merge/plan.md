# Implementation Plan: Spec documents: version numbers and test counts set at merge, by script

**Branch**: `137-spec-numbers-at-merge` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/137-spec-numbers-at-merge/spec.md`

## Summary

A TypeScript script in `scripts/` with two commands. `npm run specs:stamp [-- --dry-run] [-- --date YYYY-MM-DD]`
writes the TESTSPEC's counts, bumps each document that has fragments in `docs/specs/changes/` to its next version,
joins the fragments into its change log, removes them and rewrites the trace targets. `npm run specs:check [-- --base
<ref>]` checks fragments, counts and hand edits; CI's `gates` job runs it against the pull request's base. The engine
(`scripts/spec-docs.ts`) is pure over a file reader and a configuration (`scripts/spec-docs.config.ts`), so the web
repository copies the engine and the entry and writes its own configuration. See [research.md](research.md) and
[contracts/specs-cli.md](contracts/specs-cli.md).

## Technical Context

**Language/Version**: TypeScript 6 on Node 22, run with `tsx` (already a dev dependency), like
`scripts/merge-db-coverage.ts`

**Primary Dependencies**: none new (Node `fs`, `path`, `child_process` for `git show` in the check)

**Storage**: files: `docs/specs/*.md`, `docs/specs/changes/*.md`

**Testing**: Jest + jest-cucumber, `src/shared/runtime/__tests__/spec-docs.service.feature` (temporary trees and a
temporary git repository), `workflows.service.feature` (the CI step)

**Target Platform**: the gate container (`node:22-bookworm-slim`) and GitHub Actions `ubuntu-24.04`

**Project Type**: repository tooling

**Performance Goals**: the check runs in a few seconds in CI (one walk of `src/` and `test/`)

**Constraints**: no new dependency (a test rejects node-gyp packages); never renumber sections or ids

**Scale/Scope**: 4 documents, about 300 feature files

## Constitution Check

- I Feature-Driven Architecture: not a feature module; repository scripts live in `scripts/`, as
  `coverage-merge.ts` does. ✅
- II Strict Type Safety: strict TypeScript, no `any`; the script is in `tsconfig.json`'s `include`. ✅
- III Test-First: scenarios written first and seen red; the counts check of the repository itself runs in CI and
  by the agent, its logic in `npm test`. Principle III's text is unchanged. ✅
- IV Validated Boundaries: the entry validates its arguments and exits 1 with a usage line. ✅
- V Typed Persistence: not touched. ✅
- VI Green Build Gate: one more step in `gates`. ✅
- VII Simplicity: one engine, one config, one entry; no dependency. ✅
- VIII Atomic Commits: one commit per task, fast mode as asked. ✅

## Project Structure

### Documentation (this feature)

```text
specs/137-spec-numbers-at-merge/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── contracts/specs-cli.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
├── spec-docs.ts          # engine: counts, fragments, stamp, check (pure over a reader + config)
├── spec-docs.config.ts   # this repository's documents, fragments folder and count rows
└── specs.ts              # entry: `stamp` / `check`, arguments, git base, exit codes
src/shared/runtime/__tests__/
├── spec-docs.service.feature
└── spec-docs.service.steps.ts
docs/specs/changes/       # fragments (one per changed document per branch)
.github/workflows/ci.yml  # gates: fetch the base, npm run specs:check -- --base FETCH_HEAD
```

**Structure Decision**: follow `scripts/coverage-merge.ts` (engine) + `scripts/merge-db-coverage.ts` (entry) and its
tests in `src/shared/runtime/__tests__/`.

## Complexity Tracking

None.
