# Implementation Plan: Users get a stable id; removed users stay readable

**Branch**: `claude/clt-185-user-ids-4fb98a` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-185](https://curiouslearning.atlassian.net/browse/CLT-185) · Roadmap Stage 1 (prerequisite of F3)

## Summary

Add `users.id` (app-generated UUID, database default for the migration and the previous image), `deactivated_at` and
`deactivated_by`; turn removal into deactivation and re-adding into reactivation of the same row; filter deactivated
users in one place (`users.directory.ts`) that every credential uses; carry the id on `CurrentUser` and in the user read
models; offer `usersById` as a shared port.

## Technical Context

TypeScript 5 / Node 22, Express 5, Drizzle on PostgreSQL 16, in-memory mocks, Jest + jest-cucumber. No new
dependency. Migration `0031_user_ids` (first generated as 0030; renumbered after main's CLT-220 0030 merged, T015).

## Constitution Check

| Principle | How |
| --- | --- |
| I Feature-driven | Changes stay in `users`; other features get `UsersById`/`CurrentUser` from `src/shared/auth`; `app.ts` wires them |
| II Strict types | `CurrentUser.id` required; `UserRecord` from the table |
| III BDD test-first | Every task starts with failing scenarios (repository contract, service, API) |
| IV Validated boundaries | No new input; existing Zod schemas |
| V Typed persistence | Drizzle schema + generated migration + guarded down; mock and Postgres pass one contract |
| VI Green gate | Fast mode locally (typecheck, lint on changed files, targeted tests); full suite and test:db in CI |
| VII Simplicity | Two conditional writes instead of a transaction API; no PK change |
| VIII Atomic commits | One commit per task |

## Project Structure (touched)

```
drizzle/0031_user_ids.sql, drizzle/down/0031_user_ids.sql, drizzle/meta/*
src/features/users/  users.schema.ts, users.repository*.ts, users.fixtures.ts, users.service.ts, users.routes.ts,
                     users.types.ts, users.test-seed.ts, users.auth.mock.ts, users.directory.ts (new), index.ts, __tests__/
src/shared/auth/auth.ts                       CurrentUser.id, UserRef, UsersById
src/features/session/                         id on the caller and on SessionUser
src/features/mcp-tokens/mcp-tokens.principal.ts  owner id on the principal
src/app.ts                                    the directory, Cms.usersById
src/shared/db/__tests__/rollback.db.*, scripts.db.feature   head 0031, seeded rollbacks
test/support/*.ts                             "removed" steps deactivate
docs/openapi.yaml, docs/migrations.md
```

## Phases

1. Spec (T001).
2. Schema and migration (T002) → **stop and report** so CI runs test:db on Postgres.
3. Repository writes (T003), identity and the port (T004), service and API (T005).
4. Independent review (T006) and its fix tasks.

## Complexity Tracking

None.
