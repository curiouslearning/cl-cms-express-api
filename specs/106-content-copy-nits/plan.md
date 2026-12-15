# Implementation Plan: Content copy review nits

**Branch**: `105-content-copy-nits` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/106-content-copy-nits/spec.md`

## Summary

Three small behaviour changes in `src/shared/db/copy/` (Cache-Control compared by the store's driver; `--api-base`
refused against a different `PUBLIC_API_BASE`; a typed-link warning in the export) and document fixes in
`docs/prod-cutover-runbook.md`, `docs/content-copy.md`, DEVSPEC 33/33.1 and TESTSPEC 34 (R-50, Git Issue #105). No
route, table, migration, bundle format or dependency change.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: none new (Zod 4, `node:util` `parseArgs` as before).

**Storage**: unchanged (PostgreSQL 16 tables, uploads and content object stores, the bundle folder).

**Testing**: Jest + jest-cucumber service scenarios on memory tables and stores (`npm test`); `copy.db.feature` in
`npm run test:db` (CI's `test-db` only: no Docker on this machine).

**Target Platform**: the API image's db CLI, run by a person.

**Project Type**: web service with an operator CLI.

**Performance Goals**: unchanged (the warning scan is one walk over the kept versions' `data`).

**Constraints**: nothing written before every check passes; the export reads only.

**Scale/Scope**: 3 source files, 4 feature files, 2 operator documents, 2 living documents.

## Constitution Check

| Principle | Check |
|---|---|
| I. Feature-Driven Architecture | Changes stay in the shared copy module; the store driver comes from the existing `Stores` description; `PUBLIC_API_BASE` is read through `loadPublicApiBase` as before. ✅ |
| II. Strict Type Safety | No `any`; the driver is the existing `'local' \| 'gcs'` union. ✅ |
| III. Test-First | Each behaviour task writes its scenarios first and sees them fail for the right reason. ✅ |
| IV. Validated Boundaries | Both API bases pass the API's own rule before they are compared. Errors are `DbCommandError` with exit codes. ✅ |
| V. Typed Persistence | No schema change. ✅ |
| VI. Green Build Gate | typecheck, lint, `test:coverage` locally at every commit; `test:db` in CI only. ⚠ see Complexity Tracking |
| VII. Simplicity | No new module: one helper in `api-base.ts`, one parameter in `conflictOf`, one condition in `targetApiBase`. ✅ |
| VIII. Atomic Commits | One commit per task; living documents last, one commit each. ✅ |

Post-design re-check: unchanged.

## Project Structure

```text
specs/106-content-copy-nits/   spec.md, plan.md, research.md, quickstart.md, contracts/copy-cli.md,
                               checklists/requirements.md, tasks.md
src/shared/db/copy/load.ts     conflictOf by driver (nit 2); targetApiBase mismatch (nit 5); header comment (nit 3)
src/shared/db/copy/api-base.ts typedLinksUnderBase (nit 7)
src/shared/db/copy/export.ts   the warning lines (nit 7)
src/shared/db/__tests__/       copy-load, copy-verify, copy-export, copy-commands features and steps; copy.db
docs/content-copy.md, docs/prod-cutover-runbook.md
docs/specs/DEVSPEC.md, docs/specs/TESTSPEC.md
```

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| `npm run test:db` is not run locally before each commit (Principle VIII) | No Docker or Postgres on this machine | Impossible here; CI's `test-db` job runs it on the pull request, and each commit body says so |
