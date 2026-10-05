# Implementation Plan: Remove the learners template and SQLite

**Branch**: `005-remove-learners` (stacked on `004-production-hardening` at `a2eeb21`) | **Spec**: [spec.md](spec.md)

## Summary

Delete the unused `learners` sample feature and with it SQLite, Drizzle and the startup migration, so `npm ci` needs
no native build and the server runs with `DATA_SOURCE=mock` and no database. Update the contract, env docs,
Dockerfile, tests, README and constitution; explain the feature layout with a fictional `widgets` example.

## Technical Context

Node ≥ 22, TypeScript strict, Express 5, Zod 4, Jest + jest-cucumber. Removed: `better-sqlite3`,
`@types/better-sqlite3`, `drizzle-orm`, `drizzle-kit`. No dependency is added.

## Constitution Check (v1.1.0, re-checked against v1.2.0 after T002)

| Principle | Status |
|---|---|
| I. Feature-driven | Pass. A whole feature folder is deleted; no other feature imported it. The `learnersModule(db)` example is replaced (T002). |
| II. Strict types | Pass. No flags change. "Types for persisted data from the ORM schema" applies once tables exist (T002 wording). |
| III. BDD, test-first | Pass. Red first in T001: readiness, shutdown, container, architecture and dependency scenarios fail on the old code. API scenarios now run against fresh mock repositories (no in-memory database exists); T002 updates the wording. |
| IV. Validated boundaries | Pass. `loadEnv` loses two keys; the env-docs test keeps docs in step. |
| V. Typed persistence via ORM | Amended (T002, MINOR). Drizzle remains the ORM for real tables; no feature has tables today, so the packages leave until B-LATER-1 (research R1). |
| VI. Green build gate | Pass. All gates at every task commit, plus a clean `npm ci` and both servers booting (T001, T005). |
| VII. Simplicity | Pass. Dead hooks (`close`), config and dependencies are removed rather than kept "for later". |
| VIII. Atomic commits | Pass, with the sizing note below. |

## Task sizing note (Principle VIII)

Removing learners and removing SQLite were done as one task (T001). **Correction (T009):** they *could* have been split.
`npm ci --ignore-scripts` installs a working tree with `better-sqlite3` (its bundled `prebuilds/` binary loads), so a
commit that still lists it can be gated. The real coupling is narrower: `learners` ↔ `src/shared/db`. The schema
aggregator re-exports `learners.schema.ts`, and the migration creates its table. So the feature cannot leave without
the aggregator and migration changing in the same commit. Removing the SQLite client, the packages and the
Dockerfile lines could have been a second task. The commits stay as they are (no history rewrite). The spec-artifacts commit is docs-only on top of `a2eeb21`.
Its gates ran green here after `npm ci --ignore-scripts`: `better-sqlite3@13` ships a `prebuilds/` binary that
loads when the build step is skipped (corrected by T005; the first draft said they could not run).

## Project Structure (changes)

```
src/features/learners/            # deleted
src/shared/db/                    # deleted (client.ts, schema.ts)
drizzle/, drizzle.config.ts       # deleted
src/app.ts                        # no db dep, no learners mount, readiness = objectStore
src/server.ts                     # no createDb / migration / close
src/config/env.ts                 # no DATABASE_URL, MIGRATIONS_DIR
src/shared/runtime/shutdown.ts    # no close hook
test/support/test-app.ts          # no in-memory database, no MIGRATIONS_DIR
Dockerfile                        # no COPY drizzle, no SQLite notes
docs/openapi.yaml                 # 0.4.0, no learners, readiness without database
README.md, env.README.md, .env.example, .specify/memory/constitution.md
```

## API contract changes (for cl-cms-app)

- Removed: `GET`/`POST /api/learners`, `GET`/`DELETE /api/learners/{id}`, tag `learners`, schema `Learner`. The SPA
  never called them.
- Changed: `GET /health/ready` `checks` has only `objectStore` (the schema already allows any keys).

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected |
|---|---|---|
| T001 spans feature + infrastructure removal | done together for a single clean-install check (see the sizing note) | a split was possible (learners + aggregator/migration, then client + packages + Dockerfile); not done, and history is not rewritten (corrected by T009) |
| `CLAUDE.md` not edited by the agent (T004) | the agent's rules accept a `CLAUDE.md` change only on the user's own instruction, not relayed by another agent | editing anyway would break that rule; the full proposed text is in the report |
