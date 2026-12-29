# Implementation Plan: Audit log records role and language changes on a user

**Branch**: `178-audit-user-changes` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md) | **Issue**: #178

## Summary

One nullable json column, `audit_entries.access`, holds the role and review languages before and after. The users write
gives back the row it replaced and the row it stored; the route hands the difference to the audit log through
`res.locals` (`src/shared/http/stored.ts`), as #118 does for stored drafts; the entry answers it as `change.access`.

## Technical Context

TypeScript 5 (strict), Node 22, Express 5, Zod, Drizzle on PostgreSQL 16, Jest + jest-cucumber. No new dependency. One
migration, `0046_audit-user-access`, expand-only, with its down.

## Constitution Check

- I: `users` never imports `audit-log`; the two meet in `src/shared/http/stored.ts`, which holds the type and the
  `res.locals` accessors and no rule. Pass.
- II: one declaration of the access change, used by the column (`$type`), the answer and the users service. Pass.
- III: scenarios first, each rule once: what counts as a change in the users service feature; both rows of a write in the
  users repository contract and the stored column in the audit log's (mock and Postgres); over HTTP the connection
  between the two features. Pass.
- IV: no new input. Pass.
- V: expand-only column; down guarded by the column; the previous image names its columns on insert and select, so it
  works on the new schema. Pass.
- VII: one column rather than four, nothing in `records` (ids, searched by `?record=`). Pass.

No violation, before or after design.

## Research

- **Where "before" comes from.** Decision: the users repository's `update` answers `{ before, after }`, `before` being
  the row it holds (`for update` on Postgres). Alternatives: the row the service read first (can be older than what the
  write replaced when languages changed in between); a second read after the write (cannot see before).
- **How it reaches the entry.** Decision: `res.locals`, the issue's named pattern. Alternatives: the users feature
  writing its own entry (two entries per change, and #118 records once per request).
- **Which writes.** `POST /api/users` (before null) and `PATCH /api/users/{email}`. No MCP tool writes users.
- **Down.** `-- guard: column audit_entries.access`: it rolls back alone while no access change is recorded.

## Data model

`AccessChange` = `{ before: UserAccess | null, after: UserAccess }`; `UserAccess` = `{ role: Role, reviewLanguages:
string[] }`. `before` is null for a person added or added back. The whole value is null when the role is the same and the
languages are the same set, for every other write, and for entries from before. Languages are copied from the row, an
empty list when it holds none.

## Contract

`AuditChange` in `docs/openapi.yaml` gains the required field `access` (`AccessChange` or null). Adding a field to an
answer; nothing is removed.

## Validation

`npx jest src/features/audit-log src/features/users src/shared/http`, then the `*.db.steps.ts` of `audit-log`, `users`
and `src/shared/db` on Postgres, then the full gates.

## Project Structure

```text
drizzle/0046_audit-user-access.sql, drizzle/down/0046_audit-user-access.sql, drizzle/meta/*
src/shared/http/stored.ts
src/features/users/users.{repository,repository.mock,repository.postgres,service,routes}.ts
src/features/audit-log/audit-log.{schema,types,repository.postgres,service,changes}.ts
src/features/{users,audit-log}/__tests__/*, src/shared/db/__tests__/{rollback,scripts}.db.*
docs/openapi.yaml, docs/migrations.md, docs/specs/{PRD,DEVSPEC,TESTSPEC}.md, docs/specs/changes/178-*.md
```

## Complexity Tracking

None.
