# Implementation Plan: CI is the one full test run; more agents at once

**Branch**: `143-ci-one-full-run` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/143-ci-one-full-run/spec.md` (Git Issue #143)

## Summary

A process change in documents only. Fast mode becomes the default at every commit; the end-of-branch full local run
is dropped and CI on the pull request is a branch's one full run (a red check is fixed on the branch, one commit per
failure); a branch that adds or changes a migration runs `npm run test:db` locally once before its push; the CMS
release workflow's check step runs CI on the release pull request, one full local run of `develop` in Docker and, for
a migration, the round trip and the previous image's tests on the new schema, and the release pull request lists the
three results; full local mode stays available when a person asks; machine load is up to five agents with at most two
heavy jobs. The constitution (1.8.0 → 1.10.0, MINOR), `CLAUDE.md`, `env.README.md`, `README.md`, the tasks template,
DEVSPEC 34.1 and TESTSPEC sections 40 and 43 are edited, each paragraph only where it must change.

## Technical Context

**Language/Version**: Markdown documents; no code

**Primary Dependencies**: none

**Storage**: N/A

**Testing**: no test reads the workflow wording (spec, Clarifications); the document tests (`env-docs`,
`developer-spec.service`, `architecture`) run at each commit to show the edits break none of them, and the full gates
run once at the end (this branch follows the rules in force before it merges)

**Target Platform**: the gate containers (`node:22-bookworm-slim`, arm64, a throwaway `postgres:16`)

**Project Type**: web service (process documents only)

**Constraints**: no principle marked NON-NEGOTIABLE (II, III) is reworded; edits are kept to the paragraphs that must
change, because the unmerged #137 branch edits the same files (it takes constitution 1.9.0)

**Scale/Scope**: seven files

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | No code |
| II. Strict types (NON-NEGOTIABLE) | Unchanged: typecheck and lint still run at every commit (fast mode) |
| III. BDD, test-first (NON-NEGOTIABLE) | Unchanged wording: red inside the task; the 80% coverage now proved by CI on every pull request. No behaviour, so no scenario |
| IV. Validated boundaries | N/A |
| V. Typed persistence | Unchanged; the migration exception (local `test:db` before the push) keeps its round trip early |
| VI. Green build | Amended: every merge still needs green CI; per-commit gates are Principle VIII's fast mode |
| VII. Simplicity | Documents only; no template file added |
| VIII. Atomic commits | Amended: fast mode is the default per commit; one commit per task still holds |

Post-design re-check: no violation. Amendment MINOR (guidance materially changed, no principle removed), with a Sync
Impact Report.

## Project Structure

### Documentation (this feature)

```text
specs/143-ci-one-full-run/
├── spec.md
├── plan.md
├── tasks.md
└── checklists/requirements.md
```

### Files changed

```text
.specify/memory/constitution.md          # VI, VIII, Development Workflow (release check, review, CI), Living Specs (fast mode, machine load)
CLAUDE.md                                # Workflow (release, commits, fast mode, review, machine load), Commands, Adding a feature step 4
env.README.md                            # Local Postgres: when the full local run is used
README.md                                # the gates sentences
.specify/templates/tasks-template.md     # the gates line
docs/specs/DEVSPEC.md                    # 34.1
docs/specs/TESTSPEC.md                   # 40 (independent review row), 43 (what counts as passing)
```

No `research.md`, `data-model.md` or `contracts/`: no unknowns, data or interfaces.

## Complexity Tracking

None.
