# Implementation Plan: Reversible migrations and a schema rollback

**Branch**: `016-migration-rollback` | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md) |
**Data model**: [data-model.md](data-model.md) | **Contract**: [contracts/rollback-cli.md](contracts/rollback-cli.md)

## Summary

Each Drizzle migration gets a hand-written down, `drizzle/down/<tag>.sql`, with guard directives naming the tables and
columns it destroys. A new `db rollback --to <tag>` runs the downs newest first in one transaction and deletes their
rows from `drizzle.__drizzle_migrations`, so `migrate` re-applies them later. Guards turn a rollback that would destroy
data into a refusal unless `--allow-data-loss`; a marked database also needs `--deployment <name>`. `db status` prints
the head for the deploy script. `npm test` refuses a migration without a valid down; `npm run test:db` walks the
journal proving up → down → up with catalog snapshots.

## Technical Context

TypeScript 6 on Node 22, drizzle-orm 0.45.3 / drizzle-kit 0.31.11, `pg` 8, Postgres 16. No new dependency: argument
parsing uses `node:util` `parseArgs` plus Zod. Code in `src/shared/db/` (shared infrastructure, measured by `test:db`
coverage). The image already copies the whole `drizzle/` folder, so `drizzle/down/` ships without a Dockerfile change.

## Decisions

See research.md: R1 paired SQL downs, R2 delete the tracking row, R3 data-aware guards (none of 0000–0013 is
irreversible), R4 `--deployment` on a marked database, R5 exit codes 0–6, R6 catalog-snapshot round trip, R7 the new
image runs the rollback, R8 expand/contract, R9 advisory lock.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I | Shared infrastructure only (`src/shared/db/`, `scripts/db.ts`, `drizzle/down/`); no feature code | PASS |
| II | No `any`; CLI flags parsed by `parseArgs` and validated with Zod; typed plan and errors | PASS |
| III | Red first: `migrations.service.feature`, `rollback.service.feature`, `cli.service.feature` (npm test); `rollback.db.feature`, `scripts.db.feature` (test:db) | PASS |
| IV | CLI arguments are external input: Zod; one-line messages, never a password; distinct exit codes | PASS |
| V | Ups untouched (no edited applied migration, no push); downs are reviewed SQL; raw SQL only for the committed down files (like Drizzle's own migrator) and `sql` templates elsewhere. Principle V gains the down rule (constitution 1.4.0, MINOR) | PASS |
| VI | `npm run build` still builds `dist/db.js`; verified by running it | PASS |
| VII | No new runtime dependency; deps injected into the commands for tests | PASS |
| VIII | One commit per task T001–T005, gates at each | PASS |

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| Running down SQL with `sql.raw` | The down files are committed, reviewed SQL, executed exactly as Drizzle's migrator executes the ups | Parameterising DDL is not possible |
