# Implementation Plan: Content copy fixes before it may run against production

**Branch**: `105-content-copy-fixes` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/105-content-copy-fixes/spec.md`

## Summary

Fix the eight review findings of the content copy (R-50, Git Issue #105) in `src/shared/db/copy/` and
`src/shared/db/copy-commands.ts`: rewrite the API base in resolved gameplay documents on load (a), tie the load to the
stores meant for the marked database and name the stores in every report (b), move the requirement lists (c), compare
row digests in the verify (d), cover every moved table on Postgres with an end-to-end run (e), write files before and
outside the row transaction (f), export from one repeatable-read snapshot (g), and complete the runbook (h). The
bundle format becomes version 2. No route, table or migration changes.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: Drizzle ORM on `pg` (transaction config `isolationLevel`, `accessMode`), Zod 4, `node:util`
`parseArgs`, `node:crypto` (SHA-256). No new dependency.

**Storage**: PostgreSQL 16 (the moved tables), the uploads and content object stores (local folder or GCS), the bundle
folder on disk.

**Testing**: Jest + jest-cucumber. Service scenarios on memory tables and memory stores (`npm test`); Postgres
scenarios in `copy.db.feature` (`npm run test:db`, CI's `test-db` job only: no Docker on the author's machine).

**Target Platform**: the API image's db CLI (`node dist/db.js`), run by a person.

**Project Type**: web service with an operator CLI.

**Performance Goals**: a full test copy (thousands of rows, a few thousand files) in minutes; the row transaction no
longer waits on file uploads.

**Constraints**: the target must stay empty or fully loaded; nothing is written before every check passes; the source
is never written.

**Scale/Scope**: 27 moved tables; 7 copy feature files.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
|---|---|
| I. Feature-Driven Architecture | The copy stays shared infrastructure in `src/shared/db/copy/` and holds no feature's business rules: the base rewrite follows the stored reference paths and the `…Url` naming rule, written in the copy module, not imported from `@/features/apps` internals. `PUBLIC_API_BASE` is read through `src/config/env.ts`. ✅ |
| II. Strict Type Safety | No `any`; the manifest is Zod-parsed; the Postgres test inserts rows through the typed Drizzle tables. ✅ |
| III. Test-First | Each task writes its scenarios first and sees them fail. Service scenarios for every rule; `copy.db.feature` for Postgres. Tests removed: the left-behind example for `engine_requirement_versions`. ✅ |
| IV. Validated Boundaries | New flags go through `parseArgs` + Zod; `--api-base` through the same rule as `PUBLIC_API_BASE`. Errors are `DbCommandError` with exit codes. ✅ |
| V. Typed Persistence | No schema change, no migration. Raw SQL only through Drizzle's `sql` template (`set local time zone`). ✅ |
| VI. Green Build Gate | typecheck, lint, `test:coverage` locally at every commit; `test:db` in CI (no Docker here), said in each commit body. ⚠ see Complexity Tracking |
| VII. Simplicity | No new dependency; new modules are small pure functions (`digest.ts`, `api-base.ts`, `stores.ts`). ✅ |
| VIII. Atomic Commits | One commit per task; spec documents last, one commit each. ✅ |

Post-design re-check: unchanged, all pass (with the `test:db` note).

## Project Structure

### Documentation (this feature)

```text
specs/105-content-copy-fixes/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/copy-cli.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/config/env.ts                       # loadPublicApiBase(env)
src/shared/db/copy-commands.ts          # new flags, stores and API base wiring
src/shared/db/copy/
├── copy-plan.ts                        # requirement tables move (c)
├── tables.ts / tables.postgres.ts      # snapshot(work): one repeatable-read, read-only, UTC transaction (g)
├── bundle.ts                           # manifest v2: apiBase, stores, digests
├── digest.ts        (new)              # canonical row serialisation and table digest (d)
├── api-base.ts      (new)              # resolved URL check and base rewrite (a)
├── stores.ts        (new)              # store descriptions and the target store check (b)
├── export.ts                           # snapshot read, digests, base check, stores in the report
├── load.ts                             # store check, base rewrite, files before and outside the transaction (f)
└── verify.ts                           # digest comparison, snapshot read, stores in the report
src/shared/db/__tests__/copy-*.feature / *.steps.ts, copy.db.feature / copy.db.steps.ts, copy-fixtures.ts
docs/content-copy.md, docs/prod-cutover-runbook.md
docs/specs/PRD.md, DEVSPEC.md, TESTSPEC.md
```

**Structure Decision**: everything stays in the existing copy module; three small new files keep `load.ts` and
`export.ts` readable.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| `npm run test:db` is not run locally before each commit (Principle VIII) | The author's machine has no Docker or Postgres (the user's instruction for this work) | Running it locally is impossible here; CI's `test-db` job runs it on the pull request, and each commit body says so |
